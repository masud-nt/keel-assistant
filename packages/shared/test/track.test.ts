import { describe, it, expect } from "vitest";
import { applySet, buildContext, checkStreak, parseDuration, resolveActions, timerLeft, trackState, undoOps, type Action, type Check, type Entry } from "../src/index";
import { NOW, entry, zone } from "./helpers";

const at = (iso: string) => new Date(iso);
function run(actions: Action[], entries: Entry[] = [], now = NOW) {
  let n = 0;
  const r = resolveActions(actions, { entries, links: [], zone, now, newId: () => `n${++n}`, cause: "m" });
  const all = new Map(entries.map((e) => [e.id, e]));
  for (const op of r.ops) if (op.t === "entry") all.set(op.id, applySet(all.get(op.id), op.id, op.set, op.at));
  return { ...r, all: [...all.values()], one: [...all.values()].filter((e) => !e.deleted_at && e.kind !== "type")[0] };
}

it("reads how long something takes", () => {
  const cases: Record<string, number | undefined> = { "6 minutes": 360, "6 min": 360, "1h 30m": 5400, "90 seconds": 90, "1:30": 90, "0:45": 45, "1:00:00": 3600, "half an hour": 1800, "an hour": 3600, "2 and a half minutes": 150, "8": 480, soon: undefined, "": undefined, "400 hours": undefined };
  for (const [s, n] of Object.entries(cases)) expect(parseDuration(s), s).toBe(n);
});

describe("a timer", () => {
  const w = run([{ do: "add", kind: "task", title: "Boil eggs", timer: "6 minutes" }]);
  it("runs from now on, and isn't a task", () => {
    expect(w.one).toMatchObject({ kind: "timer", attrs: { timer: { secs: 360, end: "2026-12-30T05:06:00.000Z" } } });
    expect(w.one.status).toBeUndefined();
    expect(timerLeft(w.one.attrs!.timer, at("2026-12-30T05:01:00Z"))).toBe(300);
    expect(trackState(w.one, at("2026-12-30T05:01:00Z"), zone)).toBe("5:00 left");
    expect(trackState(w.one, at("2026-12-30T05:07:00Z"), zone)).toBe("time is up");
  });
  it("can be made longer", () => expect(run([{ do: "edit", id: w.one.id, timer: "8 minutes" }], [w.one], at("2026-12-30T05:01:00Z")).one.attrs!.timer).toMatchObject({ secs: 480, end: "2026-12-30T05:09:00.000Z" }));
});

describe("a counter", () => {
  const w = run([{ do: "add", kind: "habit", title: "No coffee", counter: "3 days ago" }]);
  it("counts from the day named", () => expect(trackState(w.one, NOW, zone)).toBe("3 days, best 3"));
  it("starts again after a slip, and keeps the best", () => {
    const r = run([{ do: "tick", id: w.one.id }], [w.one]);
    expect(trackState(r.one, NOW, zone)).toBe("0 days, best 3");
    expect(trackState(r.one, at("2027-01-04T05:00:00Z"), zone)).toBe("5 days, best 5");
    const back = undoOps(r.changes, { entries: r.all, links: [] }, NOW.toISOString());
    expect(back[0]).toMatchObject({ set: { attrs: { counter: w.one.attrs!.counter } } });
  });
});

describe("a daily check", () => {
  const w = run([{ do: "add", kind: "medicine", title: "Napa", check: ["after breakfast 9:00", "after dinner"], repeat: "daily" }]);
  it("has its times, with the clock when there is one", () => {
    expect(w.one).toMatchObject({ kind: "medicine", attrs: { check: { slots: [{ name: "after breakfast", at: "09:00" }, { name: "after dinner" }], marks: {} } } });
    expect(w.one.attrs!.repeat).toBeUndefined();
  });
  it("is ticked off by time, or whatever comes next", () => {
    const a = run([{ do: "tick", id: w.one.id, slot: "dinner", value: "skipped" }], [w.one]);
    expect(trackState(a.one, NOW, zone)).toBe("today: after breakfast open, after dinner skipped");
    const b = run([{ do: "done", id: w.one.id }], [a.one]);
    expect(b.one.attrs!.check).toMatchObject({ marks: { "2026-12-30": [1, 0] } });
    expect(b.one.status).toBeUndefined();
  });
  it("a streak counts full days, and today only once it is full", () => {
    const check: Check = { slots: [{ name: "x" }], marks: { "2026-12-27": [1], "2026-12-28": [1], "2026-12-29": [1] } };
    expect(checkStreak(check, "2026-12-30")).toBe(3);
    expect(checkStreak({ ...check, marks: { ...check.marks, "2026-12-30": [1] } }, "2026-12-30")).toBe(4);
    expect(checkStreak({ ...check, marks: { ...check.marks, "2026-12-30": [0] } }, "2026-12-30")).toBe(0);
  });
  it("one without named times is just once a day", () => expect(run([{ do: "add", kind: "habit", title: "Stretch", check: ["daily"] }]).one.attrs!.check).toMatchObject({ slots: [{ name: "" }] }));
  it("a reminder belongs to its times", () => expect(run([{ do: "add", kind: "habit", title: "Stretch", check: ["daily"], remind: "7:30" }]).one).toMatchObject({ attrs: { check: { slots: [{ name: "", at: "07:30" }] } } }));
});

describe("a log and a goal", () => {
  it("adds up what is noted, by day and week", () => {
    const w = run([{ do: "add", kind: "expense", title: "Lunch", log: "taka", value: 120 }]);
    const x = run([{ do: "tick", id: w.one.id, value: 80 }], [w.one], at("2026-12-31T05:00:00Z"));
    expect(trackState(x.one, at("2026-12-31T06:00:00Z"), zone)).toBe("80 taka today, 200 this week");
  });
  it("counts towards a goal, from zero every day when it is a daily one", () => {
    const w = run([{ do: "add", kind: "habit", title: "Water", goal: "8 glasses a day" }]);
    expect(w.one.attrs!.progress).toEqual({ now: 0, goal: 8, unit: "glasses", daily: true });
    const x = run([{ do: "tick", id: w.one.id }, { do: "tick", id: w.one.id, value: 2 }], [w.one]);
    expect(trackState(x.one, NOW, zone)).toBe("3 of 8 glasses today");
    expect(trackState(x.one, at("2026-12-31T06:00:00Z"), zone)).toBe("0 of 8 glasses today");
  });
  it("means the same thing when it is said again", () => {
    const w = run([{ do: "add", kind: "habit", title: "Water", goal: "8 glasses a day" }]);
    expect(run([{ do: "add", kind: "habit", title: "Water", goal: "10 glasses a day" }], [w.one]).all.filter((e) => e.kind === "habit")).toHaveLength(1);
  });
});

it("reaches the assistant in a group of its own, with where it stands", () => {
  const w = run([{ do: "add", kind: "habit", title: "No coffee", counter: "3 days ago" }]);
  const c = buildContext({ mode: "chat", text: "", entries: [w.one, entry({ title: "t" })], links: [], turns: [], zone, now: NOW });
  expect(c.items.find((i) => i.title === "No coffee")).toMatchObject({ group: "tracking", state: "3 days, best 3" });
});

it("a tool is noted down to be built, and changed under its own name", () => {
  const w = run([{ do: "tool", title: "Split the bill", ask: "5 people, 2350 taka" }]);
  expect(w.one).toMatchObject({ kind: "tool", title: "Split the bill", attrs: { asked: "5 people, 2350 taka" } });
  const built = applySet(w.one, w.one.id, { attrs: { html: "<p>", asked: null } }, NOW.toISOString());
  const x = run([{ do: "tool", id: w.one.id, ask: "6 people" }], [built]);
  expect(x.one.attrs).toEqual({ html: "<p>", asked: "6 people" });
  expect(run([{ do: "tool", title: "split the bill", ask: "again" }], [built]).all).toHaveLength(1);
});
it("a number written on something that is tracked is one more, not a change", () => {
  const w = run([{ do: "add", kind: "log", title: "Lunch", log: "taka", value: 120 }]);
  expect(w.one.kind).toBe("habit");
  expect((run([{ do: "edit", id: w.one.id, value: 180 }], [w.one]).one.attrs!.log as { rows: unknown[] }).rows).toHaveLength(2);
});
