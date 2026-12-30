import type { Action } from "./actions";
import { applySet, type Attrs, type Entry, type EntrySet, type Link, type Relation } from "./entry";
import { canonicalRepeat, completionPatch, dayOf, isClosed, nextOccurrence } from "./logic";
import type { Change, ChangeOp } from "./message";
import { findByName, sameTitle } from "./names";
import type { Op } from "./sync";
import { addDays, dayDiff, type Zone } from "./time";

export type World = {
  entries: Iterable<Entry>;
  links: Iterable<Link>;
  zone: Zone;
  now: Date;
  newId: () => string;
  /** Id of the message that caused the changes. */
  cause: string;
  /** Image entries sent with the message, in order. */
  photos?: string[];
};

type AddAction = Extract<Action, { do: "add" }>;
type EditAction = Extract<Action, { do: "edit" }>;
type PhotoAction = Extract<Action, { do: "photo" }>;

const KIND_NAMES: Record<string, string> = {
  todo: "task", "to-do": "task", action: "task", meeting: "event", appointment: "event", contact: "person",
  photo: "image", picture: "image", company: "project", startup: "project", venture: "project", client: "project",
};
export const canonicalKind = (kind: string | undefined): string => {
  const k = (kind ?? "").trim().toLowerCase().replace(/[\s_]+/g, "-");
  return KIND_NAMES[k] ?? (k || "task");
};

/** Kinds that never carry a status of their own. */
const STATELESS = new Set(["project", "person", "event", "idea", "note", "decision", "link", "discussion", "image", "preference"]);
/** Kinds where the same name means the same thing, so new facts are added to the one that exists. */
const UNIQUE = new Set(["project", "person"]);

/** Reads "2026-12-31" or "2026-12-31T17:00". A trailing zone is ignored: the assistant is told to write local times. */
export function parseWhen(value: unknown): { date: string; time?: string } | undefined {
  if (typeof value !== "string") return undefined;
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(value.trim());
  if (!m) return undefined;
  const real = new Date(`${m[1]}T00:00:00Z`);
  if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== m[1]) return undefined;
  if (m[2] === undefined) return { date: m[1] };
  if (+m[2] > 23 || +m[3] > 59) return { date: m[1] };
  return { date: m[1], time: `${m[2].padStart(2, "0")}:${m[3]}` };
}

/** Turns the assistant's actions into changes to the user's data. Nothing is written: the caller applies the ops. */
export function createResolver(w: World) {
  const entries = new Map<string, Entry>();
  for (const e of w.entries) entries.set(e.id, e);
  const links = new Map<string, Link>();
  for (const l of w.links) if (!l.deleted_at) links.set(l.id, l);

  const at = w.now.toISOString();
  const today = w.zone.toLocal(w.now).date;
  const ops: Op[] = [];
  const changes: Change[] = [];
  const created: string[] = [];
  const edited: string[] = [];
  let photoProject: string | undefined;

  const live = (kind: string) => [...entries.values()].filter((e) => e.kind === kind && !e.deleted_at);
  const projectLink = (id: string) => [...links.values()].find((l) => l.from === id && l.relation === "part_of");
  const projectName = (id: string) => {
    const link = projectLink(id);
    return link && entries.get(link.to)?.title;
  };

  function write(id: string, set: EntrySet) {
    ops.push({ t: "entry", id, set, at, cause: w.cause });
    entries.set(id, applySet(entries.get(id), id, set, at));
  }

  function link(from: string, to: string, relation: Relation): NonNullable<Change["links"]> {
    const l: Link = { id: w.newId(), from, to, relation };
    ops.push({ t: "link", ...l, at, cause: w.cause });
    links.set(l.id, l);
    return [{ ...l, was: "added" }];
  }

  function unlink(l: Link): NonNullable<Change["links"]> {
    ops.push({ t: "link", id: l.id, from: l.from, to: l.to, relation: l.relation, at, deleted: true, cause: w.cause });
    links.delete(l.id);
    return [{ id: l.id, from: l.from, to: l.to, relation: l.relation, was: "removed" }];
  }

  function note(change: Change): Change {
    changes.push(change);
    return change;
  }

  /** The project a name refers to, created when it is new. */
  function projectFor(name: string): string | undefined {
    const known = findByName(name, live("project"));
    if (known) return known.id;
    const title = name.trim();
    if (!title || /^(none|no project|personal|n\/?a|null|general|inbox)$/i.test(title)) return undefined;
    const id = w.newId();
    write(id, { kind: "project", title, source_message: w.cause });
    note({ op: "created", entry_id: id, kind: "project", title });
    return id;
  }

  const dueIso = (v: unknown) => {
    const p = parseWhen(v);
    return p && w.zone.toIso(p.date, p.time ?? "23:59");
  };

  /** A reminder in the last day means "the next time the clock says that". Older ones are a mistake and are left out. */
  function remindIso(v: unknown): string | undefined {
    const p = parseWhen(v);
    if (!p) return undefined;
    const time = p.time ?? "09:00";
    const iso = w.zone.toIso(p.date, time);
    const late = w.now.getTime() - Date.parse(iso);
    if (late < 0) return iso;
    return late < 86_400_000 ? w.zone.toIso(addDays(p.date, 1), time) : undefined;
  }

  const shift = (iso: string, days: number) => {
    const l = w.zone.toLocal(iso);
    return w.zone.toIso(addDays(l.date, days), l.time);
  };

  function add(a: AddAction): Change | null {
    const title = a.title?.trim();
    if (!title) return null;
    const kind = canonicalKind(a.kind);
    const twin = UNIQUE.has(kind)
      ? findByName(title, live(kind))
      : kind === "task"
        ? live("task").find((e) => !isClosed(e) && sameTitle(e.title, title) && sameProject(e.id, a.project))
        : undefined;
    if (twin) return edit({ ...a, do: "edit", id: twin.id, title: undefined, kind: undefined });

    // The project goes first, so the receipt reads "created project, then its task".
    const project = a.project && kind !== "project" ? projectFor(a.project) : undefined;
    const set: EntrySet = { kind, title, source_message: w.cause };
    if (a.note?.trim()) set.body = a.note.trim();
    if (a.priority && a.priority !== "normal") set.priority = a.priority;
    const day = parseWhen(a.day)?.date;
    if (day) set.scheduled_for = day;
    const due = dueIso(a.due);
    if (due) set.due_at = due;
    const remind = remindIso(a.remind);
    if (remind) set.remind_at = remind;

    const attrs: Attrs = {};
    if (a.people?.length) attrs.people = a.people;
    if (a.repeat) Object.assign(attrs, startRepeat(a.repeat, set));
    if (Object.keys(attrs).length) set.attrs = attrs;

    const dated = !!(set.scheduled_for || set.due_at || set.remind_at);
    if (a.status === "waiting") set.status = "waiting";
    else if (kind === "task" || (!STATELESS.has(kind) && (dated || set.priority))) set.status = "open";

    const id = w.newId();
    write(id, set);
    created.push(id);
    const added = project ? link(id, project, "part_of") : undefined;
    return note({ op: "created", entry_id: id, kind, title, project: projectName(id), ...(added ? { links: added } : {}) });
  }

  /** Pins the rule and lines the dates up with its first day. */
  function startRepeat(rule: string, set: EntrySet): Attrs {
    const given = set.scheduled_for ?? (set.due_at && w.zone.toLocal(set.due_at).date) ?? (set.remind_at && w.zone.toLocal(set.remind_at).date);
    const start = given || today;
    const pinned = canonicalRepeat(rule, start);
    if (!pinned) return {};
    const first = nextOccurrence(pinned, addDays(start, -1)) ?? start;
    const gap = dayDiff(start, first);
    if (!given || set.scheduled_for) set.scheduled_for = first;
    if (gap && set.due_at) set.due_at = shift(set.due_at, gap);
    if (gap && set.remind_at) set.remind_at = shift(set.remind_at, gap);
    return { repeat: pinned };
  }

  function sameProject(id: string, name: string | null | undefined): boolean {
    const mine = projectLink(id)?.to;
    if (!name || !mine) return true;
    return findByName(name, live("project"))?.id === mine;
  }

  function edit(a: EditAction): Change | null {
    const e = entries.get(a.id);
    if (!e || e.deleted_at) return null;
    const set: EntrySet = {};
    const put = <K extends "title" | "kind" | "status" | "priority" | "due_at" | "remind_at" | "scheduled_for" | "body">(k: K, v: EntrySet[K]) => {
      if ((v ?? null) !== (e[k] ?? null)) set[k] = v;
    };

    if (a.title?.trim()) put("title", a.title.trim());
    if (a.kind) put("kind", canonicalKind(a.kind));
    if (a.status) put("status", a.status);
    if (a.priority) put("priority", a.priority === "normal" ? null : a.priority);

    if (a.due === null) put("due_at", null);
    else if (a.due !== undefined) {
      const due = dueIso(a.due);
      if (due) put("due_at", due);
    }
    const day = parseWhen(a.day)?.date;
    if (a.day === null) put("scheduled_for", null);
    else if (day && e.kind === "event" && e.due_at) {
      if (set.due_at === undefined) put("due_at", shift(e.due_at, dayDiff(w.zone.toLocal(e.due_at).date, day)));
    } else if (day) {
      put("scheduled_for", day);
      // Planning something after its deadline means the deadline moved too.
      if (e.due_at && set.due_at === undefined && day > w.zone.toLocal(e.due_at).date) {
        put("due_at", shift(e.due_at, dayDiff(w.zone.toLocal(e.due_at).date, day)));
      }
    }

    if (a.remind === null) put("remind_at", null);
    else if (a.remind !== undefined) {
      const remind = remindIso(a.remind);
      if (remind) put("remind_at", remind);
    } else if (e.remind_at) {
      const from = dayOf(e, w.zone);
      const to = dayOf(applySet(e, e.id, set, at), w.zone);
      if (from && to && from !== to) put("remind_at", shift(e.remind_at, dayDiff(from, to)));
    }

    const text = a.note?.trim();
    if (text && !(e.body ?? "").includes(text)) put("body", e.body ? `${e.body}\n${text}` : text);

    const attrs: Attrs = {};
    if (a.repeat === null) attrs.repeat = null;
    else if (a.repeat) {
      const pinned = canonicalRepeat(a.repeat, dayOf(applySet(e, e.id, set, at), w.zone) ?? today);
      if (pinned) attrs.repeat = pinned;
    }
    if (a.people?.length) {
      const have = Array.isArray(e.attrs?.people) ? (e.attrs.people as string[]) : [];
      attrs.people = [...new Set([...have, ...a.people])];
    }
    for (const k of Object.keys(attrs)) if (JSON.stringify(attrs[k] ?? null) === JSON.stringify(e.attrs?.[k] ?? null)) delete attrs[k];
    if (Object.keys(attrs).length) set.attrs = attrs;

    let moved: NonNullable<Change["links"]> = [];
    if (a.project !== undefined && e.kind !== "project") {
      const old = projectLink(e.id);
      const target = a.project === null ? undefined : projectFor(a.project);
      if (a.project === null ? old : target && target !== old?.to) {
        if (old) moved = moved.concat(unlink(old));
        if (target) moved = moved.concat(link(e.id, target, "part_of"));
      }
    }
    if (!Object.keys(set).length && !moved.length) return null;

    if (Object.keys(set).length) write(e.id, set);
    edited.push(e.id);
    const dates = "scheduled_for" in set || "due_at" in set;
    const op: ChangeOp = dates ? "rescheduled" : "remind_at" in set && set.remind_at ? "reminder_set" : "updated";
    return record(op, e, set, moved);
  }

  function record(op: ChangeOp, before: Entry, set: EntrySet, moved: NonNullable<Change["links"]> = []): Change {
    const now = entries.get(before.id)!;
    return note({
      op,
      entry_id: before.id,
      kind: now.kind,
      title: now.title,
      project: projectName(before.id),
      before: previous(before, set),
      after: set,
      ...(moved.length ? { links: moved } : {}),
    });
  }

  function close(id: string, how: "done" | "drop" | "delete"): Change | null {
    const e = entries.get(id);
    if (!e || e.deleted_at) return null;
    if (how === "delete") {
      write(id, { deleted: true });
      return record("deleted", e, { deleted: true });
    }
    if (isClosed(e)) return null;
    if (how === "drop") {
      write(id, { status: "dropped" });
      return record("dropped", e, { status: "dropped" });
    }
    const set = completionPatch(e, w.zone, w.now);
    if (set.attrs) set.attrs = Object.fromEntries(Object.entries(set.attrs).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(e.attrs?.[k])));
    write(id, set);
    return record("completed", e, set);
  }

  function photo(a: PhotoAction): Change | null {
    const e = entries.get(w.photos?.[a.n - 1] ?? "");
    if (!e) return null;
    const set: EntrySet = {};
    if (a.title?.trim()) set.title = a.title.trim().slice(0, 120);
    if (a.text?.trim()) set.body = a.text.trim();
    if (a.project) photoProject = a.project;
    if (Object.keys(set).length) write(e.id, set);
    return null;
  }

  return {
    /** Works one action out. Returns what it changed, or null when it changed nothing. */
    apply(a: Action): Change | null {
      switch (a.do) {
        case "add":
          return add(a);
        case "edit":
          return edit(a);
        case "done":
        case "drop":
        case "delete":
          return close(a.id, a.do);
        case "photo":
          return photo(a);
        default:
          return null;
      }
    },
    /** Files the photos with what the message was about, then returns everything. Call once, at the end. */
    finish(): { ops: Op[]; changes: Change[] } {
      const about = (created.length ? created : edited)
        .filter((id) => !["project", "person"].includes(entries.get(id)!.kind))
        .slice(0, 5);
      const project = photoProject && !about.length ? projectFor(photoProject) : undefined;
      for (const id of w.photos ?? []) {
        const e = entries.get(id);
        if (!e) continue;
        const added = about.flatMap((to) => link(id, to, "attached_to")).concat(project ? link(id, project, "part_of") : []);
        note({ op: "created", entry_id: id, kind: "image", title: e.title, project: project && entries.get(project)?.title, links: added });
      }
      return { ops, changes };
    },
    /** An entry as it stands after the actions so far. */
    peek: (id: string): Entry | undefined => entries.get(id),
  };
}

export function resolveActions(actions: Iterable<Action>, w: World): { ops: Op[]; changes: Change[] } {
  const r = createResolver(w);
  for (const a of actions) r.apply(a);
  return r.finish();
}

/** The values a change is about to replace. */
function previous(e: Entry, set: EntrySet): EntrySet {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(set)) {
    if (k === "attrs") out.attrs = Object.fromEntries(Object.keys(set.attrs!).map((a) => [a, e.attrs?.[a] ?? null]));
    else if (k === "deleted") out.deleted = !!e.deleted_at;
    else if (k === "body") out.body = e.body ?? "";
    else out[k] = e[k as keyof Entry] ?? null;
  }
  return out as EntrySet;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The changes that take a message back. Anything the user has changed since is left as they put it. */
export function undoOps(changes: Change[], entriesNow: Iterable<Entry>, at: string): Op[] {
  const now = new Map<string, Entry>();
  for (const e of entriesNow) now.set(e.id, e);
  const ops: Op[] = [];
  const write = (id: string, set: EntrySet) => {
    ops.push({ t: "entry", id, set, at, cause: "undo" });
    now.set(id, applySet(now.get(id), id, set, at));
  };

  for (const c of [...changes].reverse()) {
    for (const { was, ...l } of c.links ?? []) ops.push({ t: "link", ...l, at, deleted: was === "added", cause: "undo" });
    if (!c.entry_id) continue;
    const e = now.get(c.entry_id);
    if (!e) continue;
    if (c.op === "created") {
      write(e.id, { deleted: true });
      continue;
    }
    if (!c.before || !c.after) continue;
    const back: Record<string, unknown> = {};
    for (const [k, old] of Object.entries(c.before)) {
      if (k === "attrs") {
        const attrs = Object.fromEntries(Object.entries(old as Attrs).filter(([a]) => same(e.attrs?.[a], c.after!.attrs?.[a])));
        if (Object.keys(attrs).length) back.attrs = attrs;
      } else {
        const current = k === "deleted" ? !!e.deleted_at : e[k as keyof Entry];
        if (same(current, c.after[k as keyof EntrySet])) back[k] = old;
      }
    }
    if (Object.keys(back).length) write(e.id, back as EntrySet);
  }
  return ops;
}

/** One line that says what changed, built from the changes themselves and never from the model's words. */
export function summarise(changes: Change[]): string {
  const parts: string[] = [];
  const made = changes.filter((c) => c.op === "created" && !(c.kind === "project" && changes.some((o) => o !== c && o.project === c.title)));
  const groups = new Map<string, number>();
  for (const c of made) {
    const key = `${c.kind ?? "item"}\n${c.project ?? ""}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  const saved = [...groups].map(([key, n]) => {
    const [kind, project] = key.split("\n");
    return `${n === 1 ? (/^[aeiou]/.test(kind) ? "an" : "a") : n} ${kind}${n === 1 ? "" : "s"}${project ? ` to ${project}` : ""}`;
  });
  if (saved.length) parts.push(`Saved ${joinWords(saved)}`);
  const count = (label: string, ...on: ChangeOp[]) => {
    const n = changes.filter((c) => on.includes(c.op)).length;
    if (n) parts.push(`${parts.length ? label.toLowerCase() : label} ${n}`);
  };
  count("Moved", "rescheduled");
  count("Updated", "updated", "reminder_set");
  count("Finished", "completed");
  count("Dropped", "dropped");
  count("Deleted", "deleted");
  return parts.join(", ");
}

function joinWords(xs: string[]): string {
  return xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

