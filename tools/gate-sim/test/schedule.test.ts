import { describe, it, expect } from "vitest";
import { buildDaySchedule, sessionCalls, dueItems, chatEquivalents, toMinutes } from "../src/schedule";

describe("buildDaySchedule", () => {
  const s = buildDaySchedule({ tz: "Asia/Dhaka", seed: 20261208 });

  it("has 12 sessions within 08:00–23:00, ≥20 min apart", () => {
    const sessions = s.filter((x) => x.kind === "session").map((x) => toMinutes(x.at));
    expect(sessions).toHaveLength(12);
    for (const m of sessions) {
      expect(m).toBeGreaterThanOrEqual(8 * 60);
      expect(m).toBeLessThanOrEqual(23 * 60);
    }
    for (let i = 1; i < sessions.length; i++) expect(sessions[i] - sessions[i - 1]).toBeGreaterThanOrEqual(20);
  });

  it("has brief at 08:00 and review at 21:00", () => {
    expect(s.filter((x) => x.kind === "brief").map((x) => x.at)).toEqual(["08:00"]);
    expect(s.filter((x) => x.kind === "review").map((x) => x.at)).toEqual(["21:00"]);
  });

  it("same seed → same schedule; different seed → different session times", () => {
    expect(buildDaySchedule({ tz: "Asia/Dhaka", seed: 7 })).toEqual(buildDaySchedule({ tz: "Asia/Dhaka", seed: 7 }));
    const a = buildDaySchedule({ tz: "Asia/Dhaka", seed: 1 }).map((x) => x.at);
    const b = buildDaySchedule({ tz: "Asia/Dhaka", seed: 2 }).map((x) => x.at);
    expect(a).not.toEqual(b);
  });
});

describe("sessionCalls", () => {
  it("sums to 20 chat-equivalents per day", () => {
    let total = 0;
    for (let i = 0; i < 12; i++) total += chatEquivalents(sessionCalls(i));
    expect(total).toBe(20);
  });

  it("starts every session with a sync and uses recall+create+patch per chat-equivalent", () => {
    const calls = sessionCalls(0);
    expect(calls[0]).toBe("sync");
    expect(calls.slice(1, 4)).toEqual(["recall", "create", "patch-last"]);
  });
});

describe("dueItems", () => {
  it("returns items whose time falls in the last 5 minutes (exclusive start, inclusive end)", () => {
    const sched = [
      { at: "08:00", kind: "brief" as const },
      { at: "08:03", kind: "session" as const, index: 0 },
      { at: "08:05", kind: "session" as const, index: 1 },
    ];
    expect(dueItems(sched, toMinutes("08:05")).map((x) => x.at)).toEqual(["08:03", "08:05"]);
    expect(dueItems(sched, toMinutes("08:00")).map((x) => x.at)).toEqual(["08:00"]);
  });
});
