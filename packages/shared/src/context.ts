import type { Entry, Link, Priority } from "./entry";
import { bucketise, dayOf, doneAt, inEveryBrief, isActionable, isClosed, timeOf } from "./logic";
import { fieldsOf, isInternal, typesOf, type OwnType } from "./fields";
import { rhythmOf, type Settings } from "./message";
import { search } from "./search";
import { cut } from "./text";
import { isTracked, trackState } from "./track";
import { addDays, dayDiff, localNow, type Zone } from "./time";

/** What the assistant is asked to do. */
export type Mode = "chat" | "brief" | "plan" | "steps" | "catchup";

export type ContextGroup = "focus" | "today" | "overdue" | "upcoming" | "waiting" | "someday" | "tracking" | "done" | "related";

/** One memory as the assistant sees it. Local days and times, only what helps it answer. */
export type ContextItem = {
  id: string;
  group: ContextGroup;
  kind: string;
  title: string;
  project?: string;
  /** Planned day, with the time when there is one: "2026-12-31 17:00". */
  when?: string;
  /** The deadline, when it isn't on the planned day. */
  due?: string;
  priority?: Priority;
  repeat?: string;
  /** Named in every morning brief until it is done. */
  brief?: true;
  deadline?: "fixed" | "flexible";
  ongoing?: true;
  /** Where something that goes on stands: "3 of 8 glasses today". */
  state?: string;
  fields?: Record<string, string>;
  people?: string[];
  note?: string;
  photo?: true;
  /** Touched by the last messages: what "it" and "that" usually mean. */
  recent?: true;
};

export type Turn = { role: "user" | "assistant"; text: string };

export type AssistantContext = {
  /** Local time with offset. */
  now: string;
  tz: string;
  items: ContextItem[];
  projects: string[];
  /** Sorts of things of their own, with the names of their fields. */
  types?: OwnType[];
  /** Standing preferences the user has asked to be remembered. */
  about: string[];
  turns: Turn[];
  /** When Keel comes by itself. "" is never. */
  rhythm?: { brief: string; review: string };
  /** Open items per day for the coming week (planning only). */
  load?: Record<string, number>;
  /** Open items left out to keep this short. */
  hidden?: number;
};

const LIMITS: Record<Exclude<ContextGroup, "focus">, number> = { today: 25, overdue: 15, upcoming: 18, waiting: 8, someday: 8, tracking: 12, done: 6, related: 8 };
const UPCOMING_DAYS = 30;
const RECENT_DONE_DAYS = 30;
const MAX_TURNS = 6;
const TURN_CHARS = 400;
const NOTE_CHARS = 240;
const FOCUS_NOTE_CHARS = 2000;

/** The most the server takes, and as much as a model reads quickly. */
export const MAX_CONTEXT_ITEMS = 150;
export const MAX_CONTEXT_CHARS = 24_000;
/** What goes first when there is more than that. */
const EXPENDABLE: ContextGroup[] = ["done", "someday", "upcoming", "waiting", "tracking", "overdue", "today", "related"];

const clip = (s: string, n: number) => (s.length > n ? `${cut(s, n)}…` : s);

export type ContextInput = {
  mode: Mode;
  text: string;
  entries: Iterable<Entry>;
  links: Iterable<Link>;
  turns: Turn[];
  zone: Zone;
  now: Date;
  /** The item or project on screen. */
  focusId?: string;
  settings?: Settings;
  /** Items touched by the last messages. */
  recentIds?: string[];
};

/** Chooses what the assistant needs to know for one request. Runs on the phone, so it works from everything the user has. */
export function buildContext(p: ContextInput): AssistantContext {
  const { zone, mode } = p;
  const today = zone.toLocal(p.now).date;
  const byId = new Map<string, Entry>();
  for (const e of p.entries) if (!e.deleted_at) byId.set(e.id, e);
  const live = [...byId.values()];

  const projectOf = new Map<string, Entry>();
  /** People can be in several, with a role in each. */
  const seats = new Map<string, string[]>();
  const members = new Map<string, Entry[]>();
  const photos = new Set<string>();
  for (const l of p.links) {
    if (l.deleted_at) continue;
    const [from, to] = [byId.get(l.from), byId.get(l.to)];
    if (!from || !to) continue;
    if (l.relation === "part_of" && to.kind === "project") {
      projectOf.set(from.id, to);
      if (from.kind === "person") {
        const role = (from.attrs?.roles as Record<string, unknown> | undefined)?.[to.id];
        seats.set(from.id, [...(seats.get(from.id) ?? []), typeof role === "string" ? `${to.title} (${role})` : to.title]);
      }
      const own = members.get(to.id);
      if (own) own.push(from);
      else members.set(to.id, [from]);
    }
    if (l.relation === "attached_to" && from.kind === "image") photos.add(to.id);
  }

  const items: ContextItem[] = [];
  const used = new Map<string, ContextItem>();
  const recent = new Set(p.recentIds ?? []);
  const add = (e: Entry, group: ContextGroup, noteChars = 0) => {
    const known = used.get(e.id);
    if (known) {
      if (noteChars && e.body && !known.note) known.note = clip(e.body, noteChars);
      return;
    }
    const it: ContextItem = { id: e.id, group, kind: clip(e.kind, 30), title: clip(e.title, 140) };
    const project = projectOf.get(e.id);
    const seat = seats.get(e.id);
    if (seat) it.project = clip(seat.sort().join(", "), 200);
    else if (project) it.project = clip(project.title, 60);
    if (group !== "done") {
      const day = dayOf(e, zone);
      if (day) it.when = [day, timeOf(e, zone)].filter(Boolean).join(" ");
      if (e.due_at) {
        const due = zone.toLocal(e.due_at);
        if (due.date !== day) it.due = due.time === "23:59" ? due.date : `${due.date} ${due.time}`;
      }
    }
    if (e.priority && e.priority !== "normal") it.priority = e.priority;
    if (typeof e.attrs?.repeat === "string") it.repeat = clip(e.attrs.repeat, 40);
    if (inEveryBrief(e)) it.brief = true;
    if (e.attrs?.deadline === "fixed" || e.attrs?.deadline === "flexible") it.deadline = e.attrs.deadline;
    if (e.attrs?.ongoing === true) it.ongoing = true;
    const state = isTracked(e) ? trackState(e, p.now, zone) : undefined;
    if (state) it.state = clip(state, 160);
    const own = group === "focus" || group === "related" || recent.has(e.id) ? fieldsOf(e).slice(0, 10) : [];
    if (own.length) it.fields = Object.fromEntries(own.map((f) => [f.label, clip(f.value, 80)]));
    const people = Array.isArray(e.attrs?.people) ? e.attrs.people.filter((x: unknown): x is string => typeof x === "string" && !!x) : [];
    if (people.length) it.people = people.slice(0, 5).map((x) => clip(x, 60));
    if (recent.has(e.id)) it.recent = true;
    const chars = Math.max(noteChars, it.recent ? NOTE_CHARS : 0);
    if (chars && e.body) it.note = clip(e.body, chars);
    if (photos.has(e.id)) it.photo = true;
    items.push(it);
    used.set(e.id, it);
  };

  const buckets = bucketise(live, today, zone);
  let hidden = 0;
  const addGroup = (group: Exclude<ContextGroup, "focus">, list: Entry[]) => {
    const max = LIMITS[group];
    list.slice(0, max).forEach((e) => add(e, group));
    if (group !== "done") hidden += Math.max(0, list.length - max);
  };
  const addRelated = (query: string, limit: number) => {
    for (const { entry } of search(live, query, { mode: "any", limit: limit + 4 }).slice(0, limit)) {
      if (entry.kind !== "preference" && !isInternal(entry)) add(entry, "related", NOTE_CHARS);
    }
  };

  const focus = p.focusId ? byId.get(p.focusId) : undefined;
  if (focus) {
    add(focus, "focus", FOCUS_NOTE_CHARS);
    if (focus.kind === "project") {
      // What belongs to a company includes its products' work.
      const within = [focus.id];
      for (const id of within) for (const m of members.get(id) ?? []) if (m.kind === "project" && !within.includes(m.id)) within.push(m.id);
      const own = within.flatMap((id) => members.get(id) ?? []);
      const mine = bucketise(own, today, zone);
      for (const g of ["overdue", "today", "upcoming", "waiting", "someday"] as const) mine[g].slice(0, 15).forEach((e) => add(e, g, mode === "catchup" ? NOTE_CHARS : 0));
      if (mode === "catchup") {
        own
          .filter((e) => e.status === "done" && dayDiff(zone.toLocal(doneAt(e)).date, today) <= RECENT_DONE_DAYS)
          .sort((a, b) => (doneAt(a) < doneAt(b) ? 1 : -1))
          .slice(0, 15)
          .forEach((e) => add(e, "done"));
      }
      own
        .filter((e) => !isActionable(e) && !isClosed(e) && e.kind !== "image")
        .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
        .slice(0, 15)
        .forEach((e) => add(e, "related", NOTE_CHARS));
    }
  }

  if (mode === "chat" || mode === "brief" || mode === "plan") {
    const horizon = addDays(today, mode === "chat" ? UPCOMING_DAYS : 7);
    addGroup("today", buckets.today);
    addGroup("overdue", buckets.overdue);
    addGroup("upcoming", buckets.upcoming.filter((e) => dayOf(e, zone)! <= horizon));
    addGroup("waiting", buckets.waiting);
    addGroup("someday", [...buckets.someday].sort((a, b) => Number(inEveryBrief(b)) - Number(inEveryBrief(a)) || (a.updated_at < b.updated_at ? 1 : -1)));
    if (mode === "chat") addGroup("tracking", live.filter((e) => isTracked(e) || (e.kind === "tool" && !isClosed(e))).sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1)));
    if (mode !== "brief") addGroup("done", buckets.done);
  }
  if (mode === "chat") {
    for (const id of recent) {
      const e = byId.get(id);
      if (e && !isClosed(e)) add(e, "related", NOTE_CHARS);
    }
    if (p.text.trim()) addRelated(p.text, LIMITS.related);
  }
  if (mode === "steps" && focus) addRelated(focus.title, 5);
  hidden += fit(items);

  const context: AssistantContext = {
    now: localNow(zone.tz, p.now).iso,
    tz: zone.tz,
    items,
    projects: live.filter((e) => e.kind === "project" && !isClosed(e)).map((e) => clip(projectOf.has(e.id) ? `${e.title} (part of ${projectOf.get(e.id)!.title})` : e.title, 120)).slice(0, 40),
    about: live.filter((e) => e.kind === "preference").map((e) => clip(e.body ? `${e.title}: ${e.body}` : e.title, 200)).slice(0, 20),
    turns: mode === "chat" ? p.turns.slice(-MAX_TURNS).map((t) => ({ role: t.role, text: clip(t.text, TURN_CHARS) })) : [],
  };
  if (mode === "plan") {
    const load: Record<string, number> = {};
    for (let i = 0; i < 7; i++) load[addDays(today, i)] = 0;
    for (const e of [...buckets.today, ...buckets.upcoming]) {
      const day = dayOf(e, zone)!;
      if (day in load) load[day]++;
    }
    context.load = load;
  }
  const types = typesOf(live).slice(0, 20);
  if (mode === "chat" && types.length) context.types = types;
  if (p.settings) context.rhythm = rhythmOf(p.settings);
  if (hidden) context.hidden = hidden;
  return context;
}

/** Takes the least useful items out until the rest is small enough. Returns how many open ones went. */
function fit(items: ContextItem[]): number {
  let size = JSON.stringify(items).length;
  let open = 0;
  for (const group of EXPENDABLE) {
    for (let i = items.length - 1; i >= 0 && (items.length > MAX_CONTEXT_ITEMS || size > MAX_CONTEXT_CHARS); i--) {
      if (items[i].group !== group || items[i].recent) continue;
      size -= JSON.stringify(items[i]).length + 1;
      items.splice(i, 1);
      if (group !== "done") open++;
    }
  }
  return open;
}
