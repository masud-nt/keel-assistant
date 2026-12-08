// Deterministic "realistic day" for the SurrealDB Earth active-hours gate (spec §4.4b).

export type ScheduleItem = { at: string; kind: "session" | "brief" | "review"; index?: number };
export type SimCall = "sync" | "recall" | "create" | "patch-last";

const DAY_START = 8 * 60; // 08:00
const DAY_END = 23 * 60; // 23:00
const SESSIONS = 12;
const SLOT = (DAY_END - DAY_START) / SESSIONS; // 75 min
const MAX_JITTER = SLOT - 20; // keeps sessions ≥20 min apart
const TICK = 5; // cron interval, minutes

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}
function hhmm(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Times are local to `tz` (the caller converts "now" into that zone). */
export function buildDaySchedule(opts: { tz: string; seed: number }): ScheduleItem[] {
  const rand = mulberry32(opts.seed);
  const items: ScheduleItem[] = [
    { at: "08:00", kind: "brief" },
    { at: "21:00", kind: "review" },
  ];
  for (let i = 0; i < SESSIONS; i++) {
    const at = DAY_START + Math.round(i * SLOT) + Math.floor(rand() * (MAX_JITTER + 1));
    items.push({ at: hhmm(at), kind: "session", index: i });
  }
  return items.sort((a, b) => toMinutes(a.at) - toMinutes(b.at));
}

/** 8 sessions × 2 + 4 sessions × 1 = 20 chat-equivalents/day. Each session starts with a sync. */
export function sessionCalls(i: number): SimCall[] {
  const chats = i < 8 ? 2 : 1;
  const calls: SimCall[] = ["sync"];
  for (let c = 0; c < chats; c++) calls.push("recall", "create", "patch-last");
  return calls;
}

export function chatEquivalents(calls: SimCall[]): number {
  return calls.filter((c) => c === "create").length;
}

export function briefOrReviewCalls(): SimCall[] {
  return ["sync", "recall"];
}

/** Items whose time is in (now - TICK, now]. */
export function dueItems(schedule: ScheduleItem[], nowMinutes: number): ScheduleItem[] {
  return schedule.filter((x) => {
    const m = toMinutes(x.at);
    return m > nowMinutes - TICK && m <= nowMinutes;
  });
}
