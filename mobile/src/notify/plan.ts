import { bucketise, clockOf, dayOf, inEveryBrief, isActionable, isClosed, nextTurns, timeOf, addDays, isTracked, marksOn, rhythmOf, timerLeft, trackerOf, type Check, type Timer, type Entry, type Settings, type Zone } from "@pa/shared";
import { clock, whenLabel } from "../data/format";
import type { Prefs } from "../data/storage";

export type Channel = "alarms" | "reminders" | "rhythm";
export type Planned = {
  /** The same as long as nothing about the notification changes, so only differences need rescheduling. */
  id: string;
  at: string;
  channel: Channel;
  title: string;
  body: string;
  /** What a tap opens. */
  entryId?: string;
  /** Finishing it is the only thing to do: "tomorrow" makes no sense for a timer. */
  once?: true;
  /** Which dose or habit of which day this is about. */
  slot?: { day: string; i: number };
  /** There is nothing to answer, only to open. */
  tool?: true;
  open?: "brief" | "review";
  /** The day the item was on. A repeating one may have moved on by the time someone answers. */
  turn?: string;
};
/** "In an hour" on a repeating item. It counts while the item is still on that day, so its own hour never changes. */
export type Snooze = { until: string; for: string };

type Input = {
  entries: ReadonlyMap<string, Entry>;
  settings: Settings;
  prefs: Prefs;
  now: Date;
  zone: Zone;
  projectOf(id: string): Entry | undefined;
};

/** Android keeps at most a few hundred alarms per app. The nearest ones are enough: the plan is redone on every change. */
const MAX_ITEMS = 120;
/** How far ahead to plan what comes every day, for someone who doesn't open Keel in between. */
const DAYS_AHEAD = 7;
/** Rarer things ring at least this many times without Keel being opened. */
const TURNS_AHEAD = 2;
const MIN = 60_000;

const lower = (s: string) => s[0].toLowerCase() + s.slice(1);
const relative = (s: string) => (/^(Today|Tomorrow|Yesterday)/.test(s) ? lower(s) : s);

function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** Everything the phone should ring for, worked out from scratch. */
export function planNotifications(p: Input): Planned[] {
  const items = [...p.entries.values()].flatMap((e) => {
    try {
      return [...(isActionable(e) && !isClosed(e) ? forItem(e, p) : []), ...(isTracked(e) ? forTracker(e, p) : [])];
    } catch (x) {
      // One odd item must not keep all the others from ringing.
      console.warn("no reminder for an item", x instanceof Error ? x.message : x);
      return [];
    }
  });
  // What a small tool has asked to be rung for.
  for (const e of p.entries.values()) {
    const alarm = e.kind === "tool" && !e.deleted_at ? (e.attrs?.alarm as { at: string; title: string } | undefined) : undefined;
    if (alarm && Date.parse(alarm.at) > p.now.getTime()) items.push({ id: `${e.id}:${hash([alarm.at, alarm.title].join("\n"))}`, at: new Date(alarm.at).toISOString(), channel: p.prefs.alarms ? "alarms" : "reminders", title: alarm.title || e.title, body: e.title, entryId: e.id, tool: true });
  }
  items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.title < b.title ? -1 : 1));
  return [...items.slice(0, MAX_ITEMS), ...rhythm(p)].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

function forItem(e: Entry, p: Input): Planned[] {
  const { now, zone } = p;
  const today = zone.toLocal(now).date;
  const turns = nextTurns(e, zone, now, addDays(today, DAYS_AHEAD - 1), TURNS_AHEAD + 1);
  const rings = turns.flatMap((turn) => forTurn(turn, p) ?? []);
  const snooze = e.attrs?.snooze as Snooze | undefined;
  const again = snooze?.for && snooze.for === dayOf(e, zone) ? forTurn({ ...e, remind_at: snooze.until }, p) : undefined;
  const last = addDays(today, DAYS_AHEAD);
  return [...(again ? [again] : []), ...rings.filter((r, i) => i < TURNS_AHEAD || zone.toLocal(r.at).date < last)];
}

/** A timer rings when it ends, a daily check at each of its times that is still open. */
function forTracker(e: Entry, { now, zone, prefs, projectOf }: Input): Planned[] {
  const body = projectOf(e.id)?.title;
  const ring = (at: string, title: string, text: string, channel: Channel, slot?: Planned["slot"]): Planned[] =>
    Date.parse(at) > now.getTime() ? [{ id: `${e.id}:${hash([at, channel, title, text].join("\n"))}`, at: new Date(at).toISOString(), channel, title, body: text, entryId: e.id, once: true, ...(slot ? { slot } : {}) }] : [];
  if (trackerOf(e) === "timer") {
    const t = e.attrs!.timer as Timer;
    return t.end && timerLeft(t, now) ? ring(t.end, `${e.title}: time's up`, [clockOf(t.secs), body].filter(Boolean).join(" · "), prefs.alarms ? "alarms" : "reminders") : [];
  }
  if (trackerOf(e) !== "check") return [];
  const check = e.attrs!.check as Check;
  const today = zone.toLocal(now).date;
  return Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(today, i)).flatMap((day) => {
    const marks = marksOn(check, day);
    return check.slots.flatMap((s, i) => (s.at && marks[i] === null ? ring(zone.toIso(day, s.at), e.title, s.name ? s.name[0].toUpperCase() + s.name.slice(1)   : "Time for it", "reminders", { day, i }) : []));
  });
}

function forTurn(e: Entry, { prefs, now, zone, projectOf }: Input): Planned | undefined {
  const plan = (ms: number, text: string): Planned | undefined => {
    if (ms <= now.getTime()) return undefined;
    const at = new Date(ms).toISOString();
    const channel = e.priority === "urgent" && prefs.alarms ? "alarms" : "reminders";
    const project = projectOf(e.id)?.title;
    const body = [text, project].filter(Boolean).join(" · ") || "Reminder";
    return { id: `${e.id}:${hash([at, channel, e.title, body].join("\n"))}`, at, channel, title: e.title, body, entryId: e.id, turn: dayOf(e, zone) };
  };
  const time = e.due_at && zone.toLocal(e.due_at).time;
  const due = e.due_at ? Date.parse(e.due_at) : 0;

  // Whoever sets a reminder has chosen when to be told.
  if (e.remind_at) {
    const day = zone.toLocal(e.remind_at).date;
    return plan(Date.parse(e.remind_at), e.due_at ? `${e.kind === "event" ? "Starts" : "Due"} ${relative(whenLabel(e.due_at, day, zone))}` : "");
  }
  if (!time || time === "23:59") return undefined;
  const lead = prefs.lead * MIN;
  if (e.kind === "event") {
    if (!lead) return undefined;
    return plan(due - lead, `Starts in ${minutes(prefs.lead)}, at ${clock(time)}`) ?? plan(due, "Starts now");
  }
  return plan(due - 60 * MIN, `Due in an hour, at ${clock(time)}`) ?? (lead ? plan(due - lead, `Due in ${minutes(prefs.lead)}, at ${clock(time)}`) : undefined) ?? plan(due, "Due now");
}

const minutes = (n: number) => (n === 60 ? "an hour" : `${n} min`);

function rhythm({ entries, settings, prefs, now, zone }: Input): Planned[] {
  const today = zone.toLocal(now).date;
  const out: Planned[] = [];
  const add = (open: "brief" | "review", day: string, time: string, title: string, body: string) => {
    if (!time || (open === "brief" ? prefs.briefSeen : prefs.reviewSeen) === day) return;
    const at = zone.toIso(day, time);
    if (Date.parse(at) <= now.getTime()) return;
    out.push({ id: `${open}:${day}:${hash(at + body)}`, at: new Date(at).toISOString(), channel: "rhythm", title, body, open });
  };
  const { brief, review } = rhythmOf(settings);
  const open = [...entries.values()].filter((e) => isActionable(e) && !isClosed(e));
  for (let i = 0; i < DAYS_AHEAD; i++) {
    const day = addDays(today, i);
    const own = open.filter((e) => dayOf(e, zone) === day);
    const { today: list, overdue } = bucketise(i ? own : open, day, zone);
    const pinned = open.filter((e) => inEveryBrief(e) && !list.includes(e) && !overdue.includes(e)).map((e) => e.title);
    const still = pinned.length ? ` Still open: ${pinned.length > 1 ? `${pinned.slice(0, 2).join(pinned.length > 2 ? ", " : " and ")}${pinned.length > 2 ? ` and ${pinned.length - 2} more` : ""}` : pinned[0]}.` : "";
    add("brief", day, brief, "Your day", briefLine(list, overdue.length, brief, zone) + still);
    const left = list.filter((e) => e.kind !== "event").length + overdue.length;
    add("review", day, review, "Evening review", i ? "A quick look back, and tomorrow is ready." : left ? `${left} still open. Two minutes to sort ${left === 1 ? "it" : "them"}.` : "All done today. Have a look at tomorrow.");
  }
  return out;
}

/** @param at when it is read: a meeting before that is over */
function briefLine(today: Entry[], late: number, at: string, zone: Zone): string {
  const past = (e: Entry) => (timeOf(e, zone) ?? at) < at;
  const list = today.filter((e) => e.kind !== "event" || !past(e));
  const count = [list.length && `${list.length} ${list.length === 1 ? "thing" : "things"}`, late && `${late} late`].filter(Boolean).join(", ");
  if (!count) return today.length ? "Nothing else planned today." : "Nothing planned yet.";
  const first = list[0];
  if (!first) return `${count[0].toUpperCase()}${count.slice(1)}.`;
  const time = timeOf(first, zone);
  return `${count}. ${time && !past(first) ? `First, ${first.title} at ${clock(time)}` : `Start with ${first.title}`}.`;
}
