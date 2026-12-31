import { describe, it, expect } from "vitest";
import { applySet, bucketise, buildContext, checkStreak, resolveActions, stable, trackerOf, trackState, undoOps, type Action, type Check, type Entry, type Link, type Settings } from "../src/index";
import { NOW, entry, partOf, zone } from "./helpers";

const run = (actions: Action[], entries: Entry[] = [], links: Link[] = [], now = NOW) => {
  let n = 0;
  const r = resolveActions(actions, { entries, links, zone, now, newId: () => `n${++n}`, cause: "m", settings: { tz: "Asia/Dhaka", brief_time: "08:00" } });
  const e = new Map(entries.map((x) => [x.id, x]));
  const l = new Map(links.map((x) => [x.id, x]));
  const play = (ops: typeof r.ops) => {
    for (const op of ops) {
      if (op.t === "entry") e.set(op.id, applySet(e.get(op.id), op.id, op.set, op.at));
      if (op.t === "link") l.set(op.id, { id: op.id, from: op.from, to: op.to, relation: op.relation, ...(op.deleted ? { deleted_at: op.at } : {}) });
    }
  };
  play(r.ops);
  return { ...r, e, l, play, by: (t: string) => [...e.values()].find((x) => x.title === t && x.kind !== "type")!, seats: () => [...l.values()].filter((x) => !x.deleted_at).map((x) => x.to).sort() };
};

describe("things that go on", () => {
  it("are no tasks, however urgent", () => {
    const t = run([{ do: "add", kind: "timer", title: "Eggs", timer: "6 minutes", priority: "urgent" }]).by("Eggs");
    expect(t.status).toBeUndefined();
    expect(bucketise([t], "2026-12-30", zone).someday).toEqual([]);
  });
  it("run again after they were finished", () => {
    const t = entry({ kind: "timer", title: "Eggs", status: "done", attrs: { timer: { secs: 360, end: "2026-12-30T01:00:00.000Z" } } });
    expect(run([{ do: "tick", id: t.id }], [t]).by("Eggs").status).toBeUndefined();
  });
  it("a reminder for a daily check moves its time, and rings for nothing else", () => {
    const napa = entry({ kind: "medicine", title: "Napa", status: undefined, attrs: { check: { slots: [{ name: "" }], marks: {} } } });
    const w = run([{ do: "edit", id: napa.id, remind: "21:00" }], [napa]).by("Napa");
    expect(w.remind_at).toBeUndefined();
    expect(w.attrs!.check).toMatchObject({ slots: [{ at: "21:00" }] });
  });
  it("counts from the last such day, not from a year ago", () => {
    const days = (s: string) => trackState(run([{ do: "add", kind: "habit", title: "x", counter: s }]).by("x"), NOW, zone)!.split(" ")[0];
    // NOW is a Wednesday.
    expect([days("since monday"), days("last friday"), days("wednesday"), days("yesterday"), days("last week"), days("since 3 december")]).toEqual(["2", "5", "7", "1", "7", "27"]);
  });
  it("another time a day doesn't undo a streak", () => {
    const check: Check = { slots: [{ name: "a" }, { name: "b" }], marks: { "2026-12-28": [1], "2026-12-29": [1] } };
    expect(checkStreak(check, "2026-12-30")).toBe(2);
    expect(checkStreak({ ...check, marks: { ...check.marks, "2026-12-29": [1, null] } }, "2026-12-30")).toBe(0);
  });
  it("what isn't whole is ignored, and breaks nothing", () => {
    for (const attrs of [{ check: {} }, { check: { slots: [{ name: 1 }] } }, { log: {} }, { progress: { now: "x" } }, { counter: { since: "soon" } }, { timer: {} }, { check: { slots: [{ name: "a", at: "9am" }], marks: {} } }]) {
      const e = entry({ kind: "habit", title: "x", status: undefined, attrs });
      expect(trackerOf(e), JSON.stringify(attrs)).toBeUndefined();
      expect(() => buildContext({ mode: "chat", text: "x", entries: [e], links: [], turns: [], zone, now: NOW })).not.toThrow();
    }
  });
});

describe("undo", () => {
  it("knows a value again when its keys come back in another order", () => {
    expect(stable({ b: [{ d: 1, c: 2 }], a: 1 })).toBe(stable({ a: 1, b: [{ c: 2, d: 1 }] }));
    const c = entry({ kind: "habit", title: "x", status: undefined, attrs: { counter: { since: "2026-12-01T00:00:00.000Z", best: 40 } } });
    const w = run([{ do: "tick", id: c.id }], [c]);
    const after = w.by("x").attrs!.counter as { since: string; best: number };
    w.e.set(c.id, { ...w.by("x"), attrs: { counter: { best: after.best, since: after.since } } });
    w.play(undoOps(w.changes, { entries: w.e.values(), links: [] }, NOW.toISOString()));
    expect(w.by("x").attrs!.counter).toEqual({ since: "2026-12-01T00:00:00.000Z", best: 40 });
  });
  it("puts a person back everywhere", () => {
    const [a, b] = [entry({ kind: "project", title: "A" }), entry({ kind: "project", title: "B" })];
    const p = entry({ kind: "person", title: "Rafi", status: undefined });
    const w = run([{ do: "edit", id: p.id, project: null }], [a, b, p], [partOf(p, a), partOf(p, b)]);
    expect(w.seats()).toEqual([]);
    w.play(undoOps(w.changes, { entries: w.e.values(), links: w.l.values() }, NOW.toISOString()));
    expect(w.seats()).toEqual([a.id, b.id].sort());
  });
  it("brings back the tool as it was before the change", () => {
    const t = entry({ kind: "tool", title: "Split", status: undefined, attrs: { html: "<old>" } });
    const w = run([{ do: "tool", id: t.id, ask: "bigger" }], [t]);
    w.play([{ t: "entry", id: t.id, set: { attrs: { html: "<new>", before: "<old>", asked: null } }, at: "x" }]);
    w.play(undoOps(w.changes, { entries: w.e.values(), links: [] }, NOW.toISOString()));
    expect(w.by("Split").attrs).toMatchObject({ html: "<old>" });
  });
  it("leaves a time alone that was changed by hand since", () => {
    const { changes } = run([{ do: "settings", brief: "9" }]);
    const undo = (settings: Settings) => undoOps(changes, { entries: [], links: [], settings }, "x");
    expect(undo({ tz: "x", brief_time: "07:00" })).toEqual([]);
    expect(undo({ tz: "x", brief_time: "09:00" })).toHaveLength(1);
  });
});
