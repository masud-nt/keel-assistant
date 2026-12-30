import type { Entry, EntrySet, Priority } from "./entry";
import { addDays, dayDiff, weekdayIndex, type Zone } from "./time";

/** Kinds that are containers or files, never something to do. */
const NEVER_ACTIONABLE = new Set(["project", "image", "preference"]);
/** Kinds that are kept for reference. They only show up on a day when they have one. */
const REFERENCE = new Set(["person", "idea", "decision", "note", "link", "discussion"]);

export const isDated = (e: Pick<Entry, "scheduled_for" | "due_at" | "remind_at">): boolean => !!(e.scheduled_for || e.due_at || e.remind_at);
export const isClosed = (e: Pick<Entry, "status">): boolean => e.status === "done" || e.status === "dropped";

/** Something the user could do or attend, whether or not it is finished. */
export function isActionable(e: Entry): boolean {
  if (e.deleted_at || NEVER_ACTIONABLE.has(e.kind)) return false;
  if (REFERENCE.has(e.kind)) return isDated(e);
  return e.kind === "task" || e.status !== undefined || isDated(e);
}

/** The local day an item belongs to: the planned day, else the deadline, else the reminder. */
export function dayOf(e: Entry, zone: Zone): string | undefined {
  if (e.scheduled_for) return e.scheduled_for;
  const at = e.due_at ?? e.remind_at;
  return at ? zone.toLocal(at).date : undefined;
}

/** The clock time to show next to an item on its day. 23:59 means "by the end of the day", not a time. */
export function timeOf(e: Entry, zone: Zone): string | undefined {
  const at = e.due_at ?? e.remind_at;
  if (!at) return undefined;
  const local = zone.toLocal(at);
  if (local.time === "23:59" || (e.scheduled_for && e.scheduled_for !== local.date)) return undefined;
  return local.time;
}

const RANK: Record<Priority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
export const priorityRank = (e: Pick<Entry, "priority">): number => RANK[e.priority ?? "normal"];

/** Day order: timed items by the clock, then the rest by priority, then oldest first. */
export function byDayOrder(zone: Zone) {
  return (a: Entry, b: Entry): number => {
    const ta = timeOf(a, zone) ?? "~";
    const tb = timeOf(b, zone) ?? "~";
    if (ta !== tb) return ta < tb ? -1 : 1;
    return priorityRank(a) - priorityRank(b) || (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0);
  };
}

export type Buckets = { overdue: Entry[]; today: Entry[]; upcoming: Entry[]; someday: Entry[]; waiting: Entry[]; done: Entry[] };

/** When a finished item was finished. */
export const doneAt = (e: Entry): string => (typeof e.attrs?.done_at === "string" ? e.attrs.done_at : e.updated_at);

/** Sorts everything the user could act on into the lists the app and the assistant talk about. */
export function bucketise(entries: Iterable<Entry>, today: string, zone: Zone): Buckets {
  const b: Buckets = { overdue: [], today: [], upcoming: [], someday: [], waiting: [], done: [] };
  for (const e of entries) {
    if (!isActionable(e) || e.status === "dropped") continue;
    if (e.status === "done") {
      if (zone.toLocal(doneAt(e)).date === today) b.done.push(e);
      continue;
    }
    const day = dayOf(e, zone);
    if (e.status === "waiting" && (!day || day > today)) b.waiting.push(e);
    else if (!day) b.someday.push(e);
    else if (day === today) b.today.push(e);
    else if (day > today) b.upcoming.push(e);
    else if (e.kind !== "event") b.overdue.push(e);
  }
  const order = byDayOrder(zone);
  const byDay = (x: Entry, y: Entry) => {
    const dx = dayOf(x, zone)!;
    const dy = dayOf(y, zone)!;
    return dx !== dy ? (dx < dy ? -1 : 1) : order(x, y);
  };
  b.today.sort(order);
  b.overdue.sort(byDay);
  b.upcoming.sort(byDay);
  b.someday.sort(order);
  b.waiting.sort(order);
  b.done.sort((x, y) => (doneAt(x) < doneAt(y) ? 1 : -1));
  return b;
}

// ---- Repeats --------------------------------------------------------------------------------------------------

export type Repeat = { every: "day" | "week" | "month" | "year"; days?: number[]; dom?: number };

const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Reads "daily", "weekdays", "weekly", "weekly:mon,thu", "monthly", "monthly:15" and "yearly". */
export function parseRepeat(rule: unknown): Repeat | null {
  if (typeof rule !== "string") return null;
  const [name, arg] = rule.trim().toLowerCase().split(":");
  if (name === "daily") return { every: "day" };
  if (name === "weekdays") return { every: "week", days: [1, 2, 3, 4, 5] };
  if (name === "yearly") return { every: "year" };
  if (name === "weekly") {
    if (!arg) return { every: "week" };
    const days = arg.split(",").map((d) => DAY_NAMES.indexOf(d.trim().slice(0, 3)));
    if (days.some((d) => d < 0)) return null;
    return { every: "week", days: [...new Set(days)].sort((a, b) => a - b) };
  }
  if (name === "monthly") {
    if (!arg) return { every: "month" };
    const dom = Number(arg);
    return Number.isInteger(dom) && dom >= 1 && dom <= 31 ? { every: "month", dom } : null;
  }
  return null;
}

/** Pins a rule to the weekday or date it starts on. */
export function canonicalRepeat(rule: unknown, day: string): string | undefined {
  const r = parseRepeat(rule);
  if (!r) return undefined;
  if (r.every === "day") return "daily";
  if (r.every === "year") return "yearly";
  if (r.every === "month") return `monthly:${r.dom ?? Number(day.slice(8))}`;
  const days = r.days ?? [weekdayIndex(day)];
  return days.join() === "1,2,3,4,5" ? "weekdays" : `weekly:${days.map((d) => DAY_NAMES[d]).join(",")}`;
}

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const makeDay = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(Math.min(d, daysInMonth(y, m))).padStart(2, "0")}`;

/** The first day strictly after `after` on which the rule falls. Undefined for an unreadable rule. */
export function nextOccurrence(rule: string, after: string): string | undefined {
  const r = parseRepeat(rule);
  if (!r) return undefined;
  const [y, m, d] = after.split("-").map(Number);
  if (r.every === "day") return addDays(after, 1);
  if (r.every === "year") return makeDay(y + 1, m, d);
  if (r.every === "month") {
    const dom = r.dom ?? d;
    const sameMonth = makeDay(y, m, dom);
    return sameMonth > after ? sameMonth : m === 12 ? makeDay(y + 1, 1, dom) : makeDay(y, m + 1, dom);
  }
  const days = r.days ?? [weekdayIndex(after)];
  for (let i = 1; i <= 7; i++) {
    const day = addDays(after, i);
    if (days.includes(weekdayIndex(day))) return day;
  }
  return undefined;
}

const MAX_COMPLETIONS = 60;

/** Moves an instant to another day, keeping its local clock time. */
function shiftDays(iso: string, days: number, zone: Zone): string {
  const { date, time } = zone.toLocal(iso);
  return zone.toIso(addDays(date, days), time);
}

/** What ticking an item changes: a one-off is finished, a repeating one moves to its next day. */
export function completionPatch(e: Entry, zone: Zone, now: Date): EntrySet {
  const attrs = { ...e.attrs };
  const today = zone.toLocal(now).date;
  const base = dayOf(e, zone) ?? today;
  const rule = canonicalRepeat(attrs.repeat, base);
  const next = rule && nextOccurrence(rule, base > today ? base : today);
  if (!next) return { status: "done", attrs: { ...attrs, done_at: now.toISOString() } };

  const past = Array.isArray(attrs.completions) ? (attrs.completions as unknown[]) : [];
  const patch: EntrySet = { attrs: { ...attrs, completions: [...past, now.toISOString()].slice(-MAX_COMPLETIONS) } };
  const shift = dayDiff(base, next);
  if (e.due_at) patch.due_at = shiftDays(e.due_at, shift, zone);
  if (e.remind_at) patch.remind_at = shiftDays(e.remind_at, shift, zone);
  if (e.scheduled_for || (!e.due_at && !e.remind_at)) patch.scheduled_for = next;
  return patch;
}
