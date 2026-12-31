import type { Action } from "./actions";
import { applySet, type Attrs, type Entry, type EntrySet, type Link, type Relation } from "./entry";
import { fieldKey, fieldLabel, isKnownKind } from "./fields";
import { canonicalRepeat, completionPatch, dayOf, isClosed, nextOccurrence } from "./logic";
import { rhythmOf, type Change, type ChangeOp, type Settings } from "./message";
import { findByName, sameNameInShort, sameTitle } from "./names";
import type { Op } from "./sync";
import { cut, stable } from "./text";
import { tick, trackAttrs, trackerOf, wantsTracker, type Check } from "./track";
import { addDays, dayDiff, type Zone } from "./time";
import { namesTime, parseWhen } from "./when";

export type World = {
  entries: Iterable<Entry>;
  links: Iterable<Link>;
  zone: Zone;
  now: Date;
  /** When the message was written, if it had to wait for its answer. "Tomorrow" counts from there. */
  written?: Date;
  newId: () => string;
  /** Id of the message that caused the changes. */
  cause: string;
  /** Image entries sent with the message, in order. */
  photos?: string[];
  /** The item or project whose page the message was written on. */
  focusId?: string;
  settings?: Settings;
  /** The name of the person whose notes these are. */
  me?: string;
};

type AddAction = Extract<Action, { do: "add" }>;
type EditAction = Extract<Action, { do: "edit" }>;
type PhotoAction = Extract<Action, { do: "photo" }>;
type TickAction = Extract<Action, { do: "tick" }>;
type SettingsAction = Extract<Action, { do: "settings" }>;

/** "At briefing time", "in the morning brief". */
const BRIEF = /\b(?:(?:at|in|with|during|on) )?(?:the |my )?(?:morning |daily )?brief(?:ing)?s?(?: time)?\b/i;

const KIND_NAMES: Record<string, string> = {
  todo: "task", "to-do": "task", action: "task", meeting: "event", appointment: "event", contact: "person",
  photo: "image", picture: "image", company: "project", startup: "project", venture: "project", client: "project",
  check: "habit", counter: "habit", log: "habit", goal: "habit", tracker: "habit", countdown: "timer",
};
export const canonicalKind = (kind: string | undefined): string => {
  const k = (kind ?? "").trim().toLowerCase().replace(/[\s_]+/g, "-");
  return KIND_NAMES[k] ?? (k || "task");
};

/** Kinds that never carry a status of their own. */
const STATELESS = new Set(["project", "person", "event", "idea", "note", "decision", "link", "discussion", "image", "preference"]);

const HOUR = 3_600_000;
/** When a reminder without a time may ring. */
const MOMENTS = ["09:00", "12:00", "15:00", "18:00", "21:00"];

/** Turns the assistant's actions into changes to the user's data. Nothing is written: the caller applies the ops. */
export function createResolver(w: World) {
  const entries = new Map<string, Entry>();
  for (const e of w.entries) entries.set(e.id, e);
  const links = new Map<string, Link>();
  for (const l of w.links) if (!l.deleted_at) links.set(l.id, l);

  const at = w.now.toISOString();
  let settings = w.settings;
  const said = w.written ?? w.now;
  const { date: today, time: clock } = w.zone.toLocal(said);
  const saidAt = `${today} ${clock}`;
  const ops: Op[] = [];
  const changes: Change[] = [];
  const created: string[] = [];
  const edited: string[] = [];
  let photoProject: string | undefined;

  const live = (kind: string) => [...entries.values()].filter((e) => e.kind === kind && !e.deleted_at);
  const projectLinks = (id: string) => [...links.values()].filter((l) => l.from === id && l.relation === "part_of");
  const projectLink = (id: string) => [...links.values()].find((l) => l.from === id && l.relation === "part_of");
  const projectName = (id: string) => {
    const link = projectLink(id);
    return link && entries.get(link.to)?.title;
  };

  /** What they add on a project's page, or on the page of something in it, belongs to that project. */
  const here = w.focusId ? entries.get(w.focusId) : undefined;
  const home = here && !here.deleted_at ? (here.kind === "project" ? here.id : projectLink(here.id)?.to) : undefined;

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
    const known = findByName(name, live("project"), true);
    if (known) return known.id;
    const title = name.trim();
    if (!title || /^(none|no project|personal|n\/?a|null|general|inbox)$/i.test(title)) return undefined;
    const id = w.newId();
    write(id, { kind: "project", title, source_message: w.cause });
    note({ op: "created", entry_id: id, kind: "project", title });
    return id;
  }

  /** Remembers a sort of thing and the names of its facts, so the next one is filed the same way. */
  function learn(kind: string, keys: string[]): void {
    if (isKnownKind(kind) && !keys.length) return;
    const known = live("type").find((e) => canonicalKind(e.title) === kind);
    const have = Array.isArray(known?.attrs?.fields) ? (known.attrs.fields as string[]) : [];
    const more = keys.map(fieldLabel).filter((l) => !have.includes(l));
    if (!known) write(w.newId(), { kind: "type", title: kind, attrs: { fields: more } });
    else if (more.length) write(known.id, { attrs: { fields: [...have, ...more].slice(0, 20) } });
  }

  function ownFields(fields: AddAction["fields"]): Attrs {
    return Object.fromEntries(Object.entries(fields ?? {}).flatMap(([label, v]) => (fieldKey(label).length > 2 ? [[fieldKey(label), typeof v === "string" ? v.trim() || null : v]] : [])));
  }

  /** The user is one person, whatever they are called: "me", "you", or their own name. */
  function myself(title: string): Entry | undefined {
    const own = /^(?:me|you|myself|i|the user)$/i;
    if (!own.test(title.trim()) && !(w.me && findByName(title, [{ title: w.me }], true))) return undefined;
    const people = live("person");
    return people.find((e) => e.attrs?.me === true) ?? (w.me ? findByName(w.me, people) : undefined) ?? people.find((e) => own.test(e.title.trim())) ?? { id: "", kind: "person", title: "", created_at: at, updated_at: at };
  }

  /** Whether `inner` is, or is somewhere inside, `outer`. */
  function within(inner: string, outer: string): boolean {
    for (let id: string | undefined = inner, n = 0; id && n < 20; id = projectLink(id)?.to, n++) if (id === outer) return true;
    return false;
  }

  /** Puts something in a project. People keep the ones they are in. */
  function place(e: Entry, project: string | null): NonNullable<Change["links"]> {
    const old = projectLinks(e.id);
    if (project === null) return old.flatMap(unlink);
    const target = projectFor(project);
    if (!target || old.some((l) => l.to === target) || (e.kind === "project" && within(target, e.id))) return [];
    return [...(e.kind === "person" ? [] : old.flatMap(unlink)), ...link(e.id, target, "part_of")];
  }

  /** What a person does somewhere belongs to that place. */
  function roleIn(e: Entry | undefined, project: string | undefined, role: string | undefined): Attrs {
    if (!role?.trim()) return {};
    return project ? { roles: { ...((e?.attrs?.roles as object) ?? {}), [project]: role.trim() } } : { [fieldKey("role")]: role.trim() };
  }

  /** What goes on, and which of its words made no sense. */
  function tracking(a: AddAction | EditAction, e?: Entry): { attrs: Attrs; unread?: string } {
    if (!wantsTracker(a)) return { attrs: {} };
    const attrs = trackAttrs(a, e, said, w.zone);
    const missed = [["timer", a.timer], ["counter", a.counter], ["progress", a.goal]].find(([k, v]) => v !== undefined && !attrs[k as string]);
    const check = attrs.check as Check | undefined;
    // A reminder for a daily check is a time of that check.
    const ring = check && typeof a.remind === "string" && parseWhen(a.remind, today)?.time;
    if (ring) check.slots = check.slots.map((s) => (s.at ? s : { ...s, at: ring }));
    return { attrs, ...(missed ? { unread: String(missed[1]) } : {}) };
  }

  /** Notes down what a tool should do. The phone has it built, once the answer is complete. */
  function tool(a: Extract<Action, { do: "tool" }>): Change | null {
    const known = a.id ? entries.get(a.id) : live("tool").find((e) => !!a.title && sameTitle(e.title, a.title));
    if (known && !known.deleted_at && known.kind === "tool") {
      const set: EntrySet = { attrs: { asked: a.ask } };
      write(known.id, set);
      edited.push(known.id);
      return record("updated", known, set);
    }
    if (!a.title?.trim()) return null;
    const project = a.project ? projectFor(a.project) : home;
    const id = w.newId();
    const title = a.title.trim();
    write(id, { kind: "tool", title, source_message: w.cause, attrs: { asked: a.ask } });
    created.push(id);
    const added = project ? link(id, project, "part_of") : undefined;
    return note({ op: "created", entry_id: id, kind: "tool", title, project: projectName(id), ...(added ? { links: added } : {}) });
  }

  /** A reminder for a daily check is the time of its one slot, or of those that have none yet. */
  function timesFor(e: Entry, remind: string): Attrs | undefined {
    const at = parseWhen(remind, today)?.time;
    const check = e.attrs!.check as Check;
    if (!at || (check.slots.length > 1 && check.slots.every((s) => s.at))) return undefined;
    return { check: { ...check, slots: check.slots.map((s) => (s.at && check.slots.length > 1 ? s : { ...s, at })) } };
  }

  function ticked(id: string, a: Pick<TickAction, "value" | "slot">): Change | null {
    const e = entries.get(id);
    if (!e || e.deleted_at) return null;
    const attrs = tick(e, a, said, w.zone);
    if (!attrs) return null;
    // One that was over goes on again.
    const set: EntrySet = { attrs, ...(isClosed(e) ? { status: null } : {}) };
    write(id, set);
    edited.push(id);
    return record("updated", e, set);
  }

  const dueIso = (v: unknown, day?: string) => {
    const p = parseWhen(v, saidAt, day);
    return p && w.zone.toIso(p.date, p.time ?? "23:59");
  };

  /** Models write a time into `day` now and then, which holds none. An event starts then, anything else rings then. */
  function placeTime<A extends AddAction | EditAction>(a: A, kind: string): A {
    if (!a.day || !namesTime(a.day, saidAt)) return a;
    const day = parseWhen(a.day, saidAt)!;
    const due = a.due ? parseWhen(a.due, saidAt, day.date) : undefined;
    if (kind === "event") return a.due === null || due?.time ? a : { ...a, due: a.day };
    // The same moment as the deadline says nothing new.
    return a.remind !== undefined || (due?.date === day.date && due.time === day.time) ? a : { ...a, remind: a.day };
  }

  /** `day` is the item's day, for a time without one. `due` is what "10 minutes before" counts back from. */
  function remindIso(v: unknown, day?: string, due?: string | null, repeats = false): string | undefined {
    const read = (now: string) => parseWhen(v, now, day && day > today ? day : today);
    // "Every day at 8" is no 8 in the evening just because this morning's has passed.
    const ahead = before(v, due);
    const p = ahead ?? (repeats ? read(today) : undefined) ?? read(saidAt);
    if (!p) return undefined;
    // Without a time it rings in the morning. When that has passed today, at the next good moment an hour or more away.
    const time = p.time ?? ((p.date === today && laterToday()) || "09:00");
    let iso = w.zone.toIso(p.date, time);
    const late = said.getTime() - Date.parse(iso);
    // One in the last day means "the next time the clock says that". Older ones are a mistake and are left out.
    if (late >= 24 * HOUR) return undefined;
    if (late >= 0 && !ahead) iso = w.zone.toIso(addDays(p.date, 1), time);
    if (Date.parse(iso) > w.now.getTime()) return iso;
    // Its time came while the message was waiting, or something starts sooner than that: ring right away.
    const soon = w.zone.toLocal(w.now.getTime() + 60_000);
    return w.zone.toIso(soon.date, soon.time);
  }

  /** "10 minutes before", "an hour before", "the day before". */
  function before(v: unknown, due?: string | null) {
    if (typeof v !== "string" || !due) return undefined;
    if (/^(?:on )?the (?:same )?(?:day|morning)(?: (?:of|itself).*)?$/i.test(v.trim())) return { date: w.zone.toLocal(due).date, time: "09:00" };
    const m = /^(.+?) (?:before|earlier|ahead|in advance)(?: .*)?$/i.exec(v.trim());
    if (!m) return undefined;
    const start = w.zone.toLocal(due);
    const days = /^(?:the|a|one|1) day$/i.exec(m[1]) ? 1 : Number(/^(\d{1,2}) days$/i.exec(m[1])?.[1] ?? 0);
    if (days) return { date: addDays(start.date, -days), time: start.time === "23:59" ? undefined : start.time };
    // Counting forward from midnight tells how long it is.
    const long = parseWhen(m[1], `${start.date} 00:00`);
    if (!long?.time) return undefined;
    const [h, min] = long.time.split(":").map(Number);
    const { date, time } = w.zone.toLocal(Date.parse(due) - (h * 60 + min) * 60_000);
    return { date, time };
  }

  /** The words among these that say when, but not clearly enough. */
  function unclear(a: { day?: string | null; due?: string | null; remind?: string | null }, read: { day?: unknown; due?: unknown; remind?: unknown }): Pick<Change, "unread"> {
    const unread = Object.fromEntries((["day", "due", "remind"] as const).flatMap((k) => (typeof a[k] === "string" && a[k].trim() && !read[k] ? [[k, a[k].trim()]] : [])));
    return Object.keys(unread).length ? { unread } : {};
  }

  const shift = (iso: string, days: number) => {
    const l = w.zone.toLocal(iso);
    return w.zone.toIso(addDays(l.date, days), l.time);
  };
  /**
   * "Every day at briefing time" pins an item to the brief. With one day named, it rings then.
   * A task isn't repeated just because it should be brought up every day.
   */
  function withBrief<A extends AddAction | EditAction>(a: A): A {
    if (typeof a.remind !== "string" || !BRIEF.test(a.remind)) return a;
    const rest = a.remind.replace(BRIEF, " ").replace(/\b(?:daily|every|each|always|day|morning|at|in|on|for)\b/gi, " ").trim();
    if (rest && !/\b(?:daily|every|each|always)\b/i.test(a.remind)) return { ...a, remind: a.remind.replace(BRIEF, ` at ${rhythmOf(settings ?? { tz: w.zone.tz }).brief || "08:00"}`) };
    return { ...a, brief: true, remind: undefined, ...(a.repeat === "daily" ? { repeat: undefined } : {}) };
  }

  /** Changes when Keel comes by itself. */
  function configure(a: SettingsAction): Change | null {
    let last: Change | null = null;
    for (const [key, title, words] of [["brief_time", "Morning brief", a.brief], ["review_time", "Evening review", a.review]] as const) {
      const time = words && timeOfDay(words, key === "review_time");
      if (time === undefined || !words) continue;
      const now = rhythmOf(settings ?? { tz: w.zone.tz })[key === "brief_time" ? "brief" : "review"];
      if (time === now) continue;
      settings = { ...(settings ?? { tz: w.zone.tz }), [key]: time };
      ops.push({ t: "settings", set: { [key]: time }, at });
      last = note({ op: "setting", title, settings: { before: { [key]: now }, after: { [key]: time } } });
    }
    return last;
  }
  /** "9", "at 9:30", "8 pm" or "off", which is "". An evening hour is meant when it is about the evening. */
  function timeOfDay(words: string, evening: boolean): string | undefined {
    const text = words.trim().toLowerCase();
    if (/^(?:off|never|none|no|stop)$/.test(text)) return "";
    const time = parseWhen(/^\d{1,2}(?: |$)/.test(text) && !/[ap]m/.test(text) ? `at ${text}` : text, today)?.time;
    const late = evening && time && time < "12:00" && !/am|morning/.test(text);
    return late ? `${Number(time.slice(0, 2)) + 12}${time.slice(2)}` : time;
  }

  /** The next good moment today that is an hour or more away. */
  const laterToday = () => {
    const free = w.zone.toLocal(said.getTime() + HOUR);
    return free.date === today ? MOMENTS.find((t) => t >= free.time) : undefined;
  };
  /** A reminder that moves along with its item. When its hour has passed on the new day, it rings later that day. */
  const carry = (iso: string, days: number) => {
    const moved = shift(iso, days);
    const time = w.zone.toLocal(moved).date === today && Date.parse(moved) <= said.getTime() && laterToday();
    return time ? w.zone.toIso(today, time) : moved;
  };

  function add(given: AddAction): Change | null {
    const title = given.title?.trim();
    if (!title) return null;
    const goes = tracking(given);
    const trackers = Object.keys(goes.attrs);
    // "Boil eggs, 6 minutes" is no task to tick off. It has no date either: it runs now, or every day.
    const kind = trackers.length && ["task", "reminder", "event"].includes(canonicalKind(given.kind)) ? (goes.attrs.timer ? "timer" : "habit") : canonicalKind(given.kind);
    const a = trackers.length ? { ...given, day: undefined, due: undefined, remind: undefined, repeat: undefined, status: undefined } : placeTime(withBrief(given), kind);
    const day = parseWhen(a.day, saidAt)?.date;
    const due = dueIso(a.due, day);
    const own = day ?? (due && w.zone.toLocal(due).date);
    const remind = remindIso(a.remind, own, due, !!a.repeat);
    const twin =
      kind === "person"
        ? (myself(title) ?? findByName(title, live(kind)))
        : kind === "project"
          ? live(kind).find((e) => sameNameInShort(e.title, title))
          : kind === "task"
            ? here && here.kind === kind && !isClosed(here) && sameTitle(here.title, title)
              ? here
              : live(kind).find((e) => !isClosed(e) && sameTitle(e.title, title) && sameProject(e.id, a.project) && !clashes(e, own, due, remind))
            : trackers.length && !goes.attrs.timer
              ? live(kind).find((e) => !isClosed(e) && sameTitle(e.title, title) && trackerOf(e) === trackers[0])
              : undefined;
    const me = kind === "person" && twin && (twin.attrs?.me === true || !twin.id || !!myself(title));
    if (twin?.id && me && (twin.attrs?.me !== true || (w.me && twin.title !== w.me))) {
      const set: EntrySet = { ...(w.me && twin.title !== w.me ? { title: w.me } : {}), attrs: { me: true } };
      write(twin.id, set);
      record("updated", twin, set);
    }
    if (twin?.id) return edit({ ...a, do: "edit", id: twin.id, title: undefined, kind: undefined });

    // The project goes first, so the receipt reads "created project, then its task".
    const project = a.project ? projectFor(a.project) : kind === "project" ? undefined : a.project === undefined && kind !== "preference" ? home : undefined;
    const set: EntrySet = { kind, title: me ? w.me || "Me" : title, source_message: w.cause };
    if (a.note?.trim()) set.body = a.note.trim();
    if (a.priority && a.priority !== "normal") set.priority = a.priority;
    if (day && !(kind === "event" && due)) set.scheduled_for = day;
    if (due) set.due_at = due;
    if (remind) set.remind_at = remind;
    const missed = goes.unread ? { unread: { track: goes.unread } } : unclear(a, { day, due, remind });

    const attrs: Attrs = {};
    if (a.people?.length) attrs.people = a.people;
    if (a.brief) attrs.brief = true;
    if (a.deadline && due) attrs.deadline = a.deadline;
    if (a.ongoing) attrs.ongoing = true;
    if (me) attrs.me = true;
    const facts = ownFields(a.fields);
    Object.assign(attrs, Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== null)), roleIn(undefined, project, a.role), goes.attrs);
    if (a.value !== undefined && trackers.length) Object.assign(attrs, tick({ id: "", kind, title, attrs, created_at: at, updated_at: at }, { value: a.value }, said, w.zone));
    if (a.repeat) Object.assign(attrs, startRepeat(a.repeat, set));
    if (Object.keys(attrs).length) set.attrs = attrs;

    const dated = !!(set.scheduled_for || set.due_at || set.remind_at);
    if (a.status === "waiting") set.status = "waiting";
    else if (trackers.length) set.status = undefined;
    else if (kind === "task" || (!STATELESS.has(kind) && (dated || set.priority))) set.status = "open";

    const id = w.newId();
    write(id, set);
    created.push(id);
    learn(kind, Object.keys(facts));
    const added = project && project !== id ? link(id, project, "part_of") : undefined;
    return note({ op: "created", entry_id: id, kind, title: set.title, project: projectName(id), ...(added ? { links: added } : {}), ...missed });
  }

  /** Whether an open task with the same title is about another day or another moment. One that is late isn't: naming a new day moves it. */
  function clashes(e: Entry, day: string | undefined, due: string | undefined, remind: string | undefined): boolean {
    const [now, next] = [dayOf(e, w.zone), day ?? (remind && w.zone.toLocal(remind).date)];
    if (now && now < today) return false;
    if (due && e.due_at && Date.parse(due) === Date.parse(e.due_at) && !remind) return false;
    return !!(now && next && now !== next) || !!(e.remind_at && remind && Date.parse(e.remind_at) !== Date.parse(remind)) || !!(due && timed(due) && e.due_at && timed(e.due_at) && Date.parse(due) !== Date.parse(e.due_at));
  }
  const timed = (iso: string) => w.zone.toLocal(iso).time !== "23:59";

  /** Pins the rule and lines the dates up with its first day. */
  function startRepeat(rule: string, set: EntrySet): Attrs {
    const given = set.scheduled_for ?? (set.due_at && w.zone.toLocal(set.due_at).date) ?? (set.remind_at && w.zone.toLocal(set.remind_at).date);
    const start = given || today;
    const pinned = canonicalRepeat(rule, start);
    if (!pinned) return {};
    const first = nextOccurrence(pinned, addDays(start, -1)) ?? start;
    const gap = dayDiff(start, first);
    if (set.scheduled_for || !given) set.scheduled_for = first;
    if (gap && set.due_at) set.due_at = shift(set.due_at, gap);
    if (gap && set.remind_at) set.remind_at = shift(set.remind_at, gap);
    return { repeat: pinned };
  }

  function sameProject(id: string, name: string | null | undefined): boolean {
    const mine = projectLink(id)?.to;
    if (!name || !mine) return true;
    return findByName(name, live("project"), true)?.id === mine;
  }

  function edit(given: EditAction): Change | null {
    const e = entries.get(given.id);
    if (!e || e.deleted_at) return null;
    const slots = trackerOf(e) === "check" && !given.check && typeof given.remind === "string" ? timesFor(e, given.remind) : undefined;
    const a = placeTime(withBrief(slots ? { ...given, remind: undefined } : given), given.kind ? canonicalKind(given.kind) : e.kind);
    const set: EntrySet = {};
    const put = <K extends "title" | "kind" | "status" | "priority" | "due_at" | "remind_at" | "scheduled_for" | "body">(k: K, v: EntrySet[K]) => {
      if ((v ?? null) !== (e[k] ?? null)) set[k] = v;
    };

    if (a.title?.trim()) put("title", a.title.trim());
    if (a.kind) put("kind", canonicalKind(a.kind));
    if (a.status) put("status", a.status);
    if (a.priority) put("priority", a.priority === "normal" ? null : a.priority);

    let day = parseWhen(a.day, saidAt)?.date;
    const read = { day, due: undefined as unknown, remind: undefined as unknown };
    const current = dayOf(e, w.zone);
    if (a.due === null) put("due_at", null);
    else if (a.due !== undefined) {
      const when = parseWhen(a.due, saidAt);
      read.due = when;
      // "It can wait till Saturday" moves the plan, unless that is after the deadline or before the plan.
      const deadline = e.due_at && w.zone.toLocal(e.due_at).date;
      const fits = when && e.scheduled_for && (!deadline || (when.date > e.scheduled_for && when.date < deadline));
      if (when && !when.time && !day && fits) day = when.date;
      else {
        const due = dueIso(a.due, day ?? current);
        if (due) put("due_at", due);
        if (due && (set.kind ?? e.kind) === "event") put("scheduled_for", null);
      }
    }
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
      const remind = remindIso(a.remind, day ?? (set.due_at ? w.zone.toLocal(set.due_at).date : current), set.due_at ?? e.due_at, !!(a.repeat ?? e.attrs?.repeat));
      read.remind = remind;
      if (remind) put("remind_at", remind);
    } else if (e.remind_at) {
      const next = applySet(e, e.id, set, at);
      const deadline = (x: Entry) => x.due_at && w.zone.toLocal(x.due_at).date;
      const rings = w.zone.toLocal(e.remind_at).date;
      // It belongs to the deadline when it rings on that day or there is no other, else to the planned day, else to itself.
      const [from, to] = e.due_at && (deadline(e) === rings || !e.scheduled_for) ? [deadline(e), deadline(next)] : [e.scheduled_for ?? rings, next.scheduled_for];
      if (from && to && from !== to) put("remind_at", carry(e.remind_at, dayDiff(from, to)));
    }

    const text = a.note?.trim();
    if (text && !(e.body ?? "").includes(text)) put("body", e.body ? `${e.body}\n${text}` : text);

    const attrs: Attrs = {};
    if (a.repeat === null) attrs.repeat = null;
    else if (a.repeat) {
      const pinned = canonicalRepeat(a.repeat, dayOf(applySet(e, e.id, set, at), w.zone) ?? today);
      if (pinned) attrs.repeat = pinned;
    }
    if (a.brief !== undefined) attrs.brief = a.brief || null;
    if (a.deadline) attrs.deadline = a.deadline;
    if (a.ongoing !== undefined) attrs.ongoing = a.ongoing || null;
    const own = ownFields(a.fields);
    const goes = tracking(given, e);
    Object.assign(attrs, own, goes.attrs, slots ?? {});
    if (given.value !== undefined && !wantsTracker(given)) Object.assign(attrs, tick(e, { value: given.value }, said, w.zone));
    if (a.role) Object.assign(attrs, roleIn(e, a.project ? projectFor(a.project) : projectLinks(e.id).length === 1 ? projectLink(e.id)!.to : undefined, a.role));
    learn(set.kind ?? e.kind, Object.keys(own).filter((k) => own[k] !== null));
    if (a.people?.length) {
      const have = Array.isArray(e.attrs?.people) ? (e.attrs.people as string[]) : [];
      attrs.people = [...new Set([...have, ...a.people])];
    }
    for (const k of Object.keys(attrs)) if (JSON.stringify(attrs[k] ?? null) === JSON.stringify(e.attrs?.[k] ?? null)) delete attrs[k];
    if (Object.keys(attrs).length) set.attrs = attrs;

    let moved: NonNullable<Change["links"]> = [];
    if (a.project !== undefined) moved = place(e, a.project);
    const missed = goes.unread ? { unread: { track: goes.unread } } : unclear(a, read);
    if (!Object.keys(set).length && !moved.length) return missed.unread ? note({ op: "updated", entry_id: e.id, kind: e.kind, title: e.title, project: projectName(e.id), ...missed }) : null;

    if (Object.keys(set).length) write(e.id, set);
    edited.push(e.id);
    const dates = "scheduled_for" in set || "due_at" in set;
    const op: ChangeOp = dates ? "rescheduled" : "remind_at" in set && set.remind_at ? "reminder_set" : "updated";
    return record(op, e, set, moved, missed);
  }

  function record(op: ChangeOp, before: Entry, set: EntrySet, moved: NonNullable<Change["links"]> = [], missed: Pick<Change, "unread"> = {}): Change {
    const now = entries.get(before.id)!;
    return note({
      op,
      entry_id: before.id,
      kind: now.kind,
      title: now.title,
      project: projectName(before.id),
      before: valuesBefore(before, set),
      after: set,
      ...(moved.length ? { links: moved } : {}),
      ...missed,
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
    if (how === "done" && ["check", "progress"].includes(trackerOf(e) ?? "")) return ticked(id, {});
    if (how === "drop") {
      write(id, { status: "dropped" });
      return record("dropped", e, { status: "dropped" });
    }
    const set = completionPatch(e, w.zone, said);
    if (set.attrs) set.attrs = Object.fromEntries(Object.entries(set.attrs).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(e.attrs?.[k])));
    write(id, set);
    return record("completed", e, set);
  }

  function photo(a: PhotoAction): Change | null {
    const e = entries.get(w.photos?.[a.n - 1] ?? "");
    if (!e) return null;
    const set: EntrySet = {};
    if (a.title?.trim()) set.title = cut(a.title.trim(), 120);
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
        case "tool":
          return tool(a);
        case "tick":
          return ticked(a.id, a);
        case "settings":
          return configure(a);
        default:
          return null;
      }
    },
    /** Files the photos with what the message was about, then returns everything. Call once, at the end. */
    finish(): { ops: Op[]; changes: Change[] } {
      const about = (created.length ? created : edited)
        .filter((id) => !["project", "person"].includes(entries.get(id)!.kind))
        .slice(0, 5);
      const project = about.length ? undefined : photoProject ? projectFor(photoProject) : home;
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
export function valuesBefore(e: Entry, set: EntrySet): EntrySet {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(set)) {
    if (k === "attrs") out.attrs = Object.fromEntries(Object.keys(set.attrs!).map((a) => [a, e.attrs?.[a] ?? null]));
    else if (k === "deleted") out.deleted = !!e.deleted_at;
    else if (k === "body") out.body = e.body ?? "";
    else out[k] = e[k as keyof Entry] ?? null;
  }
  return out as EntrySet;
}

const same = (a: unknown, b: unknown) => stable(a) === stable(b);
/** The server writes the same moment in its own way: 17:00+06:00 comes back as 11:00Z. */
const sameMoment = (a: unknown, b: unknown) => same(a, b) || (typeof a === "string" && typeof b === "string" && Date.parse(a) === Date.parse(b));

/** The changes that take a message back. Anything the user has changed since is left as they put it. */
export function undoOps(changes: Change[], world: { entries: Iterable<Entry>; links: Iterable<Link>; settings?: Settings }, at: string): Op[] {
  const now = new Map<string, Entry>();
  for (const e of world.entries) now.set(e.id, e);
  /** The project each item is in now. */
  const home = new Map<string, string>();
  for (const l of world.links) if (l.relation === "part_of" && !l.deleted_at) home.set(l.from, l.to);
  const ops: Op[] = [];
  const write = (id: string, set: EntrySet) => {
    ops.push({ t: "entry", id, set, at, cause: "undo" });
    now.set(id, applySet(now.get(id), id, set, at));
  };

  for (const c of [...changes].reverse()) {
    const given = c.links?.find((l) => l.was === "added" && l.relation === "part_of")?.to;
    const from = c.links?.find((l) => l.relation === "part_of")?.from;
    // People are in several projects at once, so none of them says that they have moved on.
    const elsewhere = !!from && now.get(from)?.kind !== "person" && home.get(from) !== given;
    for (const { was, ...l } of c.links ?? []) {
      const added = was === "added";
      if (l.relation === "part_of") {
        // Whoever has moved the item somewhere else since, wants it there.
        if (!added && elsewhere) continue;
        if (!added) home.set(l.from, l.to);
      }
      ops.push({ t: "link", ...l, at, deleted: added, cause: "undo" });
    }
    if (c.settings) {
      const { before, after } = c.settings;
      const kept = Object.entries(after).every(([k, v]) => !world.settings || (world.settings[k as keyof Settings] ?? v) === v);
      if (kept) ops.push({ t: "settings", set: before, at });
    }
    if (!c.entry_id) continue;
    const e = now.get(c.entry_id);
    if (!e) continue;
    if (c.op === "created") {
      write(e.id, { deleted: true });
      continue;
    }
    if (!c.before || !c.after) continue;
    const back: Record<string, unknown> = {};
    // A tool that has been changed meanwhile goes back to how it was. Its own data stays.
    if (c.after.attrs?.asked && !e.attrs?.asked && typeof e.attrs?.before === "string") {
      write(e.id, { attrs: { html: e.attrs.before, before: e.attrs.html ?? null } });
      continue;
    }
    for (const [k, old] of Object.entries(c.before)) {
      if (k === "attrs") {
        const attrs = Object.fromEntries(Object.entries(old as Attrs).filter(([a]) => same(e.attrs?.[a], c.after!.attrs?.[a])));
        if (Object.keys(attrs).length) back.attrs = attrs;
      } else {
        const current = k === "deleted" ? !!e.deleted_at : e[k as keyof Entry];
        if ((k === "due_at" || k === "remind_at" ? sameMoment : same)(current, c.after[k as keyof EntrySet])) back[k] = old;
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
  const settings = changes.filter((c) => c.op === "setting").length;
  if (settings) parts.push(`${parts.length ? "changed" : "Changed"} ${settings === 1 ? "a setting" : `${settings} settings`}`);
  return parts.join(", ");
}

function joinWords(xs: string[]): string {
  return xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

