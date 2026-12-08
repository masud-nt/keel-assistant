import { describe, it, expect } from "vitest";
import { scoreRun, type Fixture, type State } from "../score";

const fx = (expect_: Fixture["expect"], tz = "UTC"): Fixture => ({ name: "t", tz, now: "2026-12-08T10:00:00Z", messages: [], expect: expect_ });
const e = (id: string, kind: string, title: string, extra: Record<string, unknown> = {}) => ({ id, kind, title, body: "", ...extra });

describe("scoreRun", () => {
  it("perfect state → 1", () => {
    const state: State = {
      entries: [e("p", "project", "Startup B"), e("t", "task", "Ship beta backend", { due_at: "2026-12-20T12:00:00Z" })],
      links: [{ from: "t", to: "p", relation: "part_of" }],
    };
    const r = scoreRun(fx([{ kind: "task", title_any: ["beta"], project: "B", due_date: "2026-12-20" }]), state);
    expect(r).toMatchObject({ matched: 1, total: 1, duplicateProjects: 0, score: 1 });
  });

  it("missing one of two → 0.5", () => {
    const state: State = { entries: [e("t", "task", "Ship beta")], links: [] };
    const r = scoreRun(fx([{ kind: "task", title_any: ["beta"] }, { kind: "idea", title_any: ["loyalty"] }]), state);
    expect(r.score).toBe(0.5);
  });

  it('two projects named "B" and "Company B" → duplicateProjects 1', () => {
    const state: State = { entries: [e("p1", "project", "B"), e("p2", "project", "Company B")], links: [] };
    const r = scoreRun(fx([{ kind: "project", title_any: ["B"] }]), state);
    expect(r.duplicateProjects).toBe(1);
    expect(r.score).toBe(0.75);
  });

  it("title_any matching is case-insensitive substring (title or body)", () => {
    const state: State = { entries: [e("t", "task", "Landing PAGE for D"), e("n", "note", "Supplier", { body: "Karim delivers fabric" })], links: [] };
    const r = scoreRun(fx([{ kind: "task", title_any: ["landing page"] }, { kind: "note", title_any: ["karim"] }]), state);
    expect(r.matched).toBe(2);
  });

  it("due_date compares the local date in the fixture tz", () => {
    const state: State = { entries: [e("t", "task", "Call", { due_at: "2026-12-09T20:00:00Z" })], links: [] };
    expect(scoreRun(fx([{ kind: "task", title_any: ["call"], due_date: "2026-12-10" }], "Asia/Dhaka"), state).matched).toBe(1);
    expect(scoreRun(fx([{ kind: "task", title_any: ["call"], due_date: "2026-12-10" }], "UTC"), state).matched).toBe(0);
  });

  it("extra entries beyond 2 are penalised", () => {
    const state: State = { entries: ["a", "b", "c", "d", "e"].map((x) => e(x, "task", `t ${x}`)), links: [] };
    const r = scoreRun(fx([{ kind: "task", title_any: ["t a"] }]), state);
    expect(r.extraEntries).toBe(4);
    expect(r.score).toBeCloseTo(1 - 0.05 * 2);
  });

  it("kind matching tolerates synonyms task/todo", () => {
    const state: State = { entries: [e("t", "todo", "Ship beta")], links: [] };
    expect(scoreRun(fx([{ kind: "task", title_any: ["beta"] }]), state).matched).toBe(1);
  });
});

describe("scoreRun flexible matching", () => {
  it('kind "event|task" accepts either', () => {
    const state: State = { entries: [e("t", "task", "Meet CEO")], links: [] };
    expect(scoreRun(fx([{ kind: "event|task", title_any: ["ceo"] }]), state).matched).toBe(1);
  });

  it("date_any matches due_at, remind_at (local) or scheduled_for", () => {
    const viaSched: State = { entries: [e("t", "event", "Meet CEO", { scheduled_for: "2026-12-09" })], links: [] };
    const viaRemind: State = { entries: [e("t", "event", "Meet CEO", { remind_at: "2026-12-09T04:00:00Z" })], links: [] };
    const wrong: State = { entries: [e("t", "event", "Meet CEO", { due_at: "2026-12-08T17:00:00Z" })], links: [] };
    const x = [{ kind: "event", title_any: ["ceo"], date_any: "2026-12-09" }];
    expect(scoreRun(fx(x, "Asia/Dhaka"), viaSched).matched).toBe(1);
    expect(scoreRun(fx(x, "Asia/Dhaka"), viaRemind).matched).toBe(1);
    expect(scoreRun(fx(x, "Asia/Dhaka"), wrong).matched).toBe(0);
  });
});
