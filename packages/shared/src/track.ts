import type { Attrs, Entry } from "./entry";
import { isClosed } from "./logic";
import { addDays, dayDiff, weekdayIndex, type Zone } from "./time";
import { parseWhen } from "./when";

/*
 * Things that go on: a timer, days without something, a daily check, a log, a goal. Each is one attribute of an item.
 * They keep moments, never what is left, so they are right however long the app was closed.
 */

export type Timer = { secs: number; /** When it rings. */ end?: string; /** Paused with this much to go. */ left?: number };
export type Counter = { since: string; /** In days. */ best: number };
/** 1 is done, 0 is skipped. */
export type Mark = 0 | 1 | null;
export type Check = { slots: Array<{ name: string; at?: string }>; marks: Record<string, Mark[]> };
export type Log = { unit: string; rows: Array<[at: string, value: number]> };
export type Progress = { now: number; goal: number; unit: string; daily?: boolean; /** The day `now` is about. */ day?: string };
export const TRACKERS = ["timer", "counter", "check", "log", "progress"] as const;
export type Tracker = (typeof TRACKERS)[number];

const isMoment = (v: unknown) => typeof v === "string" && !Number.isNaN(Date.parse(v));
const isNumber = (v: unknown) => typeof v === "number" && Number.isFinite(v);
/** Another version, or a write that broke off, can leave half of one. That counts as none. */
const WHOLE: { [K in Tracker]: (v: Record<string, unknown>) => boolean } = {
  timer: (v) => isNumber(v.secs) && (v.end === undefined || isMoment(v.end)) && (v.left === undefined || isNumber(v.left)),
  counter: (v) => isMoment(v.since) && isNumber(v.best),
  check: (v) =>
    Array.isArray(v.slots) &&
    v.slots.length > 0 &&
    v.slots.every((s: unknown) => !!s && typeof (s as Check["slots"][0]).name === "string" && ((s as Check["slots"][0]).at === undefined || /^([01]\d|2[0-3]):[0-5]\d$/.test(String((s as Check["slots"][0]).at)))) &&
    !!v.marks &&
    typeof v.marks === "object" &&
    Object.values(v.marks).every(Array.isArray),
  log: (v) => typeof v.unit === "string" && Array.isArray(v.rows) && v.rows.every((r: unknown) => Array.isArray(r) && isMoment(r[0]) && isNumber(r[1])),
  progress: (v) => isNumber(v.now) && isNumber(v.goal) && typeof v.unit === "string",
};
export const trackerOf = (e: Pick<Entry, "attrs">): Tracker | undefined => TRACKERS.find((t) => !!e.attrs?.[t] && typeof e.attrs[t] === "object" && WHOLE[t](e.attrs[t] as Record<string, unknown>));
export const isTracked = (e: Entry): boolean => !e.deleted_at && !isClosed(e) && trackerOf(e) !== undefined;
const get = <T>(e: Pick<Entry, "attrs">, key: Tracker) => e.attrs![key] as T;

const KEEP_DAYS = 120;
const KEEP_ROWS = 500;
const DAY = 86_400_000;

// ---- Timer ----------------------------------------------------------------------------------------------------

const WORDS: Record<string, string> = { "half an": "0.5", "half a": "0.5", an: "1", a: "1", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", twelve: "12", fifteen: "15", twenty: "20", thirty: "30" };
/** "6 minutes", "1h 30m", "1:30". A number on its own is minutes. In seconds. */
export function parseDuration(value: unknown): number | undefined {
  if (typeof value === "number") return parseDuration(String(value));
  if (typeof value !== "string") return undefined;
  let text = value.trim().toLowerCase();
  const clock = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/.exec(text);
  let secs = 0;
  if (clock) secs = Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
  else {
    text = text.replace(/^(half an?|[a-z]+)(?= )/, (w) => WORDS[w] ?? w).replace(/(\d+) and a half/g, (_, n) => String(Number(n) + 0.5));
    if (/^\d+(?:\.\d+)?$/.test(text)) text += " min";
    for (const m of text.matchAll(/(\d+(?:\.\d+)?) ?(h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?)\b/g)) secs += Number(m[1]) * (m[2][0] === "h" ? 3600 : m[2][0] === "m" ? 60 : 1);
  }
  secs = Math.round(secs);
  return secs > 0 && secs <= 24 * 3600 ? secs : undefined;
}
export const startTimer = (secs: number, now: Date): Timer => ({ secs, end: new Date(now.getTime() + secs * 1000).toISOString() });
/** Whole seconds to go, 0 when it is over. */
export function timerLeft(timer: unknown, now: Date): number {
  const t = timer as Timer;
  return t.end ? Math.max(0, Math.ceil((Date.parse(t.end) - now.getTime()) / 1000)) : (t.left ?? t.secs);
}
export const pauseTimer = (t: Timer, now: Date): Timer => ({ secs: t.secs, left: timerLeft(t, now) });
export const resumeTimer = (t: Timer, now: Date): Timer => ({ ...startTimer(timerLeft(t, now) || t.secs, now), secs: t.secs });
/** 65 is "1:05". */
export function clockOf(secs: number): string {
  const [h, m, s] = [Math.floor(secs / 3600), Math.floor(secs / 60) % 60, String(secs % 60).padStart(2, "0")];
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

// ---- Counter --------------------------------------------------------------------------------------------------

export function counterDays(c: Counter, now: Date): { days: number; best: number } {
  const days = Math.max(0, Math.floor((now.getTime() - Date.parse(c.since)) / DAY));
  return { days, best: Math.max(days, c.best) };
}
/** Starts again from now. The best run so far is kept. */
export const slip = (c: Counter, now: Date): Counter => ({ since: now.toISOString(), best: counterDays(c, now).best });

function readCounter(value: string, now: Date, zone: Zone): Counter | undefined {
  const { date, time } = zone.toLocal(now);
  const ago = /^(\d{1,4}|an?|one|two|three|four|five|six|seven) (day|week|month)s?(?: ago)?$/i.exec(value.trim());
  if (ago) return { since: new Date(now.getTime() - Number(WORDS[ago[1].toLowerCase()] ?? ago[1]) * { day: 1, week: 7, month: 30 }[ago[2].toLowerCase() as "day"] * DAY).toISOString(), best: 0 };
  if (/^(?:now|today|true|yes|0|start)$/i.test(value.trim())) return { since: now.toISOString(), best: 0 };
  if (/^yesterday$/i.test(value.trim())) return { since: new Date(now.getTime() - DAY).toISOString(), best: 0 };
  const last = /^(?:since |from |on |last )*(sun|mon|tue|wed|thu|fri|sat)[a-z]*$/i.exec(value.trim());
  if (last) {
    const back = (weekdayIndex(date) - ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].indexOf(last[1].toLowerCase()) + 7) % 7 || 7;
    return { since: new Date(zone.toIso(addDays(date, -back), "00:00")).toISOString(), best: 0 };
  }
  if (/^(?:since )?last (?:week|month)$/i.test(value.trim())) return { since: new Date(now.getTime() - (/week/i.test(value) ? 7 : 30) * DAY).toISOString(), best: 0 };
  // "Since 3 january" is the last one, where a date usually means the next.
  let day = parseWhen(value.replace(/^since /i, ""), `${date} ${time}`)?.date;
  while (day && day > date) day = `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`;
  return day ? { since: new Date(zone.toIso(day, "00:00")).toISOString(), best: 0 } : undefined;
}

// ---- Daily check ----------------------------------------------------------------------------------------------

export const marksOn = (c: Check, day: string): Mark[] => c.slots.map((_, i) => c.marks[day]?.[i] ?? null);
export function markCheck(c: Check, day: string, slot: number, mark: Mark): Check {
  const on = marksOn(c, day);
  on[slot] = mark;
  const oldest = addDays(day, -KEEP_DAYS);
  const marks = Object.fromEntries(Object.entries({ ...c.marks, [day]: on }).filter(([d, m]) => d > oldest && m.some((x) => x !== null)));
  return { ...c, marks };
}
/** Days in a row on which everything was done. Today counts once it is full, and breaks it once something is skipped. */
export function checkStreak(c: Check, today: string): number {
  // A past day had as many times as were kept for it: adding one now changes nothing about it.
  const full = (day: string) => (day === today ? marksOn(c, day).every((m) => m === 1) : !!c.marks[day]?.length && c.marks[day].every((m) => m === 1));
  if (marksOn(c, today).includes(0)) return 0;
  let n = full(today) ? 1 : 0;
  for (let day = addDays(today, -1); full(day) && n < KEEP_DAYS; day = addDays(day, -1)) n++;
  return n;
}
/** `today` without the clock: "at 9" is nine in the morning, also when that has passed. */
function readSlots(names: string[], today: string): Check["slots"] {
  return names.slice(0, 8).map((given) => {
    const time = /\b(?:at )?(\d{1,2}(?::\d{2})? ?(?:[ap]m)?)$/i.exec(given.trim());
    const at = time && parseWhen(`at ${time[1]}`, today)?.time;
    const name = (at ? given.trim().slice(0, time.index) : given).replace(/\bat\s*$/i, "").trim();
    return { name: /^(?:daily|every day|once(?: a day)?|day|yes|true|done)$/i.test(name) ? "" : name, ...(at ? { at } : {}) };
  });
}

// ---- Log and goal ---------------------------------------------------------------------------------------------

export function logTotals(l: Log, now: Date, zone: Zone): { today: number; week: number; days: Array<{ day: string; sum: number }> } {
  const today = zone.toLocal(now).date;
  const monday = addDays(today, -((weekdayIndex(today) + 6) % 7));
  const days = Array.from({ length: 7 }, (_, i) => ({ day: addDays(today, i - 6), sum: 0 }));
  let week = 0;
  for (const [at, value] of l.rows) {
    const day = zone.toLocal(at).date;
    if (day >= monday && day <= today) week += value;
    const slot = days[6 - dayDiff(day, today)];
    if (slot) slot.sum += value;
  }
  return { today: days[6].sum, week, days };
}
export const addToLog = (l: Log, value: number, now: Date): Log => ({ ...l, rows: [...l.rows, [now.toISOString(), value] as [string, number]].slice(-KEEP_ROWS) });

export const progressNow = (p: Progress, today: string): number => (p.daily && p.day !== today ? 0 : p.now);
export const addProgress = (p: Progress, value: number, today: string): Progress => ({ ...p, now: Math.max(0, round(progressNow(p, today) + value)), ...(p.daily ? { day: today } : {}) });
function readGoal(value: string): Progress | undefined {
  const m = /^(?:(\d+(?:\.\d+)?) (?:of|\/) )?(\d+(?:\.\d+)?)\s*(.*)$/i.exec(value.trim());
  if (!m || !Number(m[2])) return undefined;
  const daily = /\b(?:a|per|each|every) day\b|\bdaily\b/i.test(m[3]);
  return { now: Number(m[1] ?? 0), goal: Number(m[2]), unit: m[3].replace(/\b(?:(?:a|per|each|every) day|daily)\b/gi, "").trim().slice(0, 30), ...(daily ? { daily } : {}) };
}

// ---- What the assistant asks for ------------------------------------------------------------------------------

export type TrackRequest = { timer?: string; counter?: string; check?: string[]; log?: string; goal?: string };
export const wantsTracker = (a: TrackRequest): boolean => a.timer !== undefined || a.counter !== undefined || !!a.check?.length || a.log !== undefined || a.goal !== undefined;

/** The attributes for what was asked, or nothing for what makes no sense. What is there already goes on. */
export function trackAttrs(a: TrackRequest, e: Pick<Entry, "attrs"> | undefined, now: Date, zone: Zone): Attrs {
  const out: Attrs = {};
  const secs = parseDuration(a.timer);
  if (secs) out.timer = startTimer(secs, now);
  if (a.counter !== undefined) {
    const old = e?.attrs?.counter as Counter | undefined;
    const c = readCounter(a.counter, now, zone);
    if (c) out.counter = { ...c, best: old?.best ?? 0 };
  }
  if (a.check?.length) out.check = { slots: readSlots(a.check, zone.toLocal(now).date), marks: (e?.attrs?.check as Check | undefined)?.marks ?? {} };
  if (a.log !== undefined) out.log = { unit: a.log.trim().slice(0, 30), rows: (e?.attrs?.log as Log | undefined)?.rows ?? [] };
  if (a.goal !== undefined) {
    const p = readGoal(a.goal);
    const old = e?.attrs?.progress as Progress | undefined;
    if (p) out.progress = old ? { ...p, now: p.now || old.now, ...(old.day ? { day: old.day } : {}) } : p;
  }
  return out;
}

/** One more: a dose taken, a glass, 120 taka, or the coffee that ends a run. */
export function tick(e: Entry, given: { value?: string | number; slot?: string }, now: Date, zone: Zone): Attrs | undefined {
  const kind = trackerOf(e);
  const today = zone.toLocal(now).date;
  const number = typeof given.value === "number" ? given.value : /^[+-]?\d+(?:[.,]\d+)?/.test(given.value ?? "") ? Number.parseFloat((given.value as string).replace(",", ".")) : undefined;
  switch (kind) {
    case "timer":
      return { timer: startTimer(parseDuration(given.value) ?? get<Timer>(e, "timer").secs, now) };
    case "counter":
      return { counter: slip(get<Counter>(e, "counter"), now) };
    case "check": {
      const c = get<Check>(e, "check");
      const on = marksOn(c, today);
      const words = (given.slot ?? "").toLowerCase().replace(/^(?:after|before|at|the) /, "");
      const named = words ? c.slots.findIndex((s) => s.name.toLowerCase().includes(words) || words.includes(s.name.toLowerCase() || "\n")) : -1;
      const slot = named >= 0 ? named : on.findIndex((m) => m === null);
      if (slot < 0) return undefined;
      return { check: markCheck(c, today, slot, /skip|miss|forgot|not|no\b|^0$|false/i.test(String(given.value ?? "")) ? 0 : 1) };
    }
    case "log":
      return number === undefined ? undefined : { log: addToLog(get<Log>(e, "log"), number, now) };
    case "progress":
      return { progress: addProgress(get<Progress>(e, "progress"), number ?? 1, today) };
    default:
      return undefined;
  }
}

const round = (n: number) => Math.round(n * 100) / 100;
/** 1234.5 is "1,234.5". */
export const amount = (n: number): string => {
  const [whole, part] = String(round(n)).split(".");
  return whole.replace(/\B(?=(\d{3})+$)/g, ",") + (part ? `.${part}` : "");
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Where it stands, in a few words. */
export function trackState(e: Entry, now: Date, zone: Zone): string | undefined {
  const today = zone.toLocal(now).date;
  switch (trackerOf(e)) {
    case "timer": {
      const t = get<Timer>(e, "timer");
      const left = timerLeft(t, now);
      return left ? `${clockOf(left)} left${t.end ? "" : ", paused"}` : "time is up";
    }
    case "counter": {
      const { days, best } = counterDays(get<Counter>(e, "counter"), now);
      return `${plural(days, "day")}, best ${best}`;
    }
    case "check": {
      const c = get<Check>(e, "check");
      const word = (m: Mark) => (m === 1 ? "done" : m === 0 ? "skipped" : "open");
      const streak = checkStreak(c, today);
      return `today: ${marksOn(c, today).map((m, i) => `${c.slots[i].name} ${word(m)}`.trim()).join(", ")}${streak > 1 ? `, ${streak} days in a row` : ""}`;
    }
    case "log": {
      const l = get<Log>(e, "log");
      const t = logTotals(l, now, zone);
      return `${amount(t.today)}${l.unit ? ` ${l.unit}` : ""} today, ${amount(t.week)} this week`;
    }
    case "progress": {
      const p = get<Progress>(e, "progress");
      return `${amount(progressNow(p, today))} of ${amount(p.goal)}${p.unit ? ` ${p.unit}` : ""}${p.daily ? " today" : ""}`;
    }
    default:
      return undefined;
  }
}
