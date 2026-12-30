import { describe, it, expect } from "vitest";
import { buildContext, cut, MAX_CONTEXT_CHARS, MAX_CONTEXT_ITEMS, type AssistantContext, type Entry, type Link } from "../src/index";
import { NOW, entry, partOf, zone } from "./helpers";

type P = Partial<Parameters<typeof buildContext>[0]>;
const ctx = (entries: Entry[], p: P = {}, links: Link[] = []) =>
  buildContext({ mode: "chat", text: "", entries, links, turns: [], zone, now: NOW, ...p });
const group = (c: AssistantContext, g: string) => c.items.filter((i) => i.group === g).map((i) => i.title);
const item = (c: AssistantContext, title: string) => c.items.find((i) => i.title === title);

describe("buildContext for a conversation", () => {
  it("lists open work by group, with project, day, time and flags", () => {
    const b = entry({ kind: "project", title: "Company B" });
    const deck = entry({ title: "Deck", due_at: "2026-12-30T17:00:00+06:00", priority: "urgent", attrs: { people: ["Rafi"], repeat: "daily" } });
    const c = ctx([b, deck, entry({ title: "Old", scheduled_for: "2026-12-28" }), entry({ title: "Later", scheduled_for: "2027-01-02", due_at: "2027-01-05T18:00:00+06:00" }), entry({ title: "Some day" }), entry({ title: "Contract", status: "waiting" })], {}, [partOf(deck, b)]);
    expect(item(c, "Deck")).toEqual({ id: deck.id, group: "today", kind: "task", title: "Deck", project: "Company B", when: "2026-12-30 17:00", priority: "urgent", people: ["Rafi"], repeat: "daily" });
    expect(item(c, "Later")).toMatchObject({ group: "upcoming", when: "2027-01-02", due: "2027-01-05 18:00" });
    expect([group(c, "overdue"), group(c, "someday"), group(c, "waiting")]).toEqual([["Old"], ["Some day"], ["Contract"]]);
    expect(c.projects).toEqual(["Company B"]);
  });
  it("adds what the message is about, with its note", () => {
    const d = entry({ kind: "decision", title: "Pricing stays at $19", body: "No yearly discount" });
    const c = ctx([d, entry({ kind: "idea", title: "Loyalty cards" })], { text: "what did we decide on pricing?" });
    expect(c.items).toEqual([{ id: d.id, group: "related", kind: "decision", title: "Pricing stays at $19", note: "No yearly discount" }]);
  });
  it("marks what the last messages touched, so 'move it' has something to point at", () => {
    const [t, i] = [entry({ title: "Call", scheduled_for: "2026-12-30" }), entry({ kind: "idea", title: "Cards" })];
    const c = ctx([t, i], { recentIds: [t.id, i.id] });
    expect(item(c, "Call")).toMatchObject({ group: "today", recent: true });
    expect(item(c, "Cards")).toMatchObject({ group: "related", recent: true });
  });
  it("puts the item on screen first, with its whole note", () => {
    const f = entry({ title: "Contract", body: "x".repeat(900), scheduled_for: "2027-02-20" });
    const c = ctx([entry({ title: "a", scheduled_for: "2026-12-30" }), f], { focusId: f.id });
    expect(c.items[0]).toMatchObject({ id: f.id, group: "focus" });
    expect(c.items[0].note).toHaveLength(900);
    expect(c.items.filter((i) => i.id === f.id)).toHaveLength(1);
  });
  it("on a project screen, includes that project's work and decisions", () => {
    const p = entry({ kind: "project", title: "B", body: "Beta on 20 Jan" });
    const [t, d] = [entry({ title: "far off", scheduled_for: "2027-06-01" }), entry({ kind: "decision", title: "Use Stripe" })];
    const c = ctx([p, t, d, entry({ kind: "decision", title: "Elsewhere" })], { focusId: p.id }, [partOf(t, p), partOf(d, p)]);
    expect(c.items.map((i) => i.title)).toEqual(["B", "far off", "Use Stripe"]);
    expect(c.items[0].note).toBe("Beta on 20 Jan");
  });
  it("carries standing preferences and recent turns, clipped", () => {
    const c = ctx([entry({ kind: "preference", title: "Keep replies to one line" })], { turns: Array.from({ length: 12 }, (_, i) => ({ role: "user" as const, text: `${i} ${"y".repeat(900)}` })) });
    expect(c.about).toEqual(["Keep replies to one line"]);
    expect(c.turns).toHaveLength(6);
    expect(c.turns[5].text.startsWith("11 ")).toBe(true);
    expect(c.turns[0].text.length).toBeLessThanOrEqual(401);
  });
  it("stays small however much there is", () => {
    const many = Array.from({ length: 800 }, (_, i) => entry({ title: `Task number ${i} about shipping`, body: "z".repeat(500), ...(i % 3 ? { scheduled_for: i % 2 ? "2026-12-30" : "2026-12-20" } : {}) }));
    const c = ctx(many, { text: "shipping" });
    expect(c.items.length).toBeLessThanOrEqual(90);
    expect(JSON.stringify(c).length).toBeLessThan(22_000);
    expect(c.hidden).toBeGreaterThan(600);
  });
  it("never sends more than the server takes, and keeps what matters most", () => {
    const p = entry({ kind: "project", title: "B" });
    const many = (n: number, more: Partial<Entry>) => Array.from({ length: n }, (_, i) => entry({ title: `Pricing ${more.scheduled_for ?? "x"} ${i} ${"long ".repeat(30)}`, ...more }));
    const own = [...many(20, { scheduled_for: "2026-12-28" }), ...many(20, { scheduled_for: "2026-12-30" }), ...many(20, { scheduled_for: "2027-01-02" }), ...many(20, {}), ...many(20, { status: "waiting" }), ...many(20, { kind: "decision", status: undefined, body: "b".repeat(900) })];
    const others = [...many(40, { scheduled_for: "2026-12-29" }), ...many(40, { scheduled_for: "2026-12-30" }), ...many(40, { scheduled_for: "2027-01-03" })];
    const c = ctx([p, ...own, ...others, entry({ kind: "decision", title: "Pricing stays at $19", status: undefined, body: "No yearly discount" })], { focusId: p.id, text: "what did we decide on pricing stays?" }, own.map((e) => partOf(e, p)));
    expect(c.items.length).toBeLessThanOrEqual(MAX_CONTEXT_ITEMS);
    expect(JSON.stringify(c.items).length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
    expect(c.items[0].group).toBe("focus");
    expect(group(c, "related")).toContain("Pricing stays at $19");
    expect(group(c, "someday")).toEqual([]);
    expect(group(c, "today").length).toBeGreaterThan(20);
    expect(c.items.length + c.hidden!).toBeGreaterThan(150);
  });
  it("never cuts an emoji in half", () => {
    expect([cut("ab\u{1F600}cd", 3), cut("ab\u{1F600}cd", 4), cut("ab", 5)]).toEqual(["ab", "ab\u{1F600}", "ab"]);
    expect(item(ctx([entry({ title: `${"x".repeat(139)}\u{1F600}`, scheduled_for: "2026-12-30" })]), `${"x".repeat(139)}…`)).toBeDefined();
  });
  it("skips photos' files, deleted and finished items, but keeps today's finished ones", () => {
    const c = ctx([entry({ title: "gone", deleted_at: "2026-12-01T00:00:00Z" }), entry({ title: "old", status: "done", attrs: { done_at: "2026-12-01T00:00:00Z" } }), entry({ title: "ticked", status: "done", attrs: { done_at: NOW.toISOString() } })]);
    expect(c.items.map((i) => [i.title, i.group])).toEqual([["ticked", "done"]]);
  });
});

describe("buildContext for other jobs", () => {
  it("planning sees today, overdue and how full the next week is", () => {
    const c = ctx([entry({ title: "a", scheduled_for: "2026-12-30" }), entry({ title: "b", scheduled_for: "2026-12-31" }), entry({ title: "c", scheduled_for: "2026-12-31" }), entry({ kind: "idea", title: "i" })], { mode: "plan" });
    expect(c.load).toEqual({ "2026-12-30": 1, "2026-12-31": 2, "2027-01-01": 0, "2027-01-02": 0, "2027-01-03": 0, "2027-01-04": 0, "2027-01-05": 0 });
    expect(group(c, "today")).toEqual(["a"]);
  });
  it("breaking an item down sees that item and what relates to it, not the whole list", () => {
    const f = entry({ title: "Launch beta" });
    const c = ctx([f, entry({ title: "Unrelated", scheduled_for: "2026-12-30" }), entry({ kind: "note", title: "Beta testers list" })], { mode: "steps", focusId: f.id });
    expect(c.items.map((i) => i.title)).toEqual(["Launch beta", "Beta testers list"]);
  });
  it("catching up on a project sees what was finished lately too", () => {
    const p = entry({ kind: "project", title: "B" });
    const d = entry({ title: "Shipped", status: "done", attrs: { done_at: "2026-12-22T00:00:00Z" } });
    const old = entry({ title: "Ancient", status: "done", attrs: { done_at: "2026-08-22T00:00:00Z" } });
    const c = ctx([p, d, old], { mode: "catchup", focusId: p.id }, [partOf(d, p), partOf(old, p)]);
    expect(c.items.map((i) => [i.title, i.group])).toEqual([["B", "focus"], ["Shipped", "done"]]);
  });
});
