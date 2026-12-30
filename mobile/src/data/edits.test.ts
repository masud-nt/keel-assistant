import type { Entry } from "@pa/shared";
import { createData } from "./data";
import { createEdits } from "./edits";
import { memoryStorage } from "./storage";

const AT = "2026-12-30T05:00:00.000Z"; // Wednesday, 11:00 in Dhaka
const row = (id: string, p: Partial<Entry> = {}): Entry => ({ id, kind: "task", title: id, status: p.kind && p.kind !== "task" ? undefined : "open", created_at: AT, updated_at: AT, ...p });

function setup(entries: Entry[]) {
  let n = 0;
  const storage = memoryStorage();
  storage.write({ entries, settings: { tz: "Asia/Dhaka" } });
  const data = createData({ storage, sync: async () => { throw new Error("offline"); }, now: () => new Date(AT), newId: () => `n${++n}`, schedule: () => {} });
  return { data, edits: createEdits(data), get: (id: string) => data.get().entries.get(id)! };
}

it("finishes, and takes it back", () => {
  const t = setup([row("a"), row("b")]);
  const { undo } = t.edits.done(["a", "b"]);
  expect([t.get("a").status, t.get("b").status]).toEqual(["done", "done"]);
  undo();
  expect([t.get("a").status, t.get("a").attrs?.done_at, t.get("b").status]).toEqual(["open", undefined, "open"]);
});
it("reopens something finished long ago", () => {
  const t = setup([row("a", { status: "done", attrs: { done_at: "2026-11-01T00:00:00Z", x: 1 } })]);
  t.edits.reopen("a");
  expect(t.get("a")).toMatchObject({ status: "open", attrs: { x: 1 } });
  expect(t.get("a").attrs).not.toHaveProperty("done_at");
});
it("moves things to another day, keeping their time, or takes the date away", () => {
  const t = setup([row("a", { scheduled_for: "2026-12-30" }), row("call", { kind: "event", due_at: "2026-12-30T15:00:00+06:00", remind_at: "2026-12-30T14:00:00+06:00" }), row("due", { due_at: "2026-12-30T17:00:00+06:00" })]);
  t.edits.move(["a", "call", "due"], "2027-01-02");
  expect(t.get("a").scheduled_for).toBe("2027-01-02");
  expect(t.get("call")).toMatchObject({ due_at: "2027-01-02T15:00:00+06:00", remind_at: "2027-01-02T14:00:00+06:00" });
  expect(t.get("due").due_at).toBe("2027-01-02T17:00:00+06:00");
  t.edits.move(["due"], null);
  expect(t.get("due")).not.toHaveProperty("due_at");
  expect(t.get("due")).not.toHaveProperty("scheduled_for");
});
it("changes any field and can put it back, unless it was changed again since", () => {
  const t = setup([row("a", { title: "old", priority: "high" })]);
  const first = t.edits.set("a", { title: "new", priority: null });
  expect(t.get("a")).toMatchObject({ title: "new" });
  expect(t.get("a")).not.toHaveProperty("priority");
  t.edits.set("a", { title: "newer" });
  first.undo();
  expect(t.get("a")).toMatchObject({ title: "newer", priority: "high" });
});
it("does nothing when nothing changes", () => {
  const t = setup([row("a", { title: "same" })]);
  t.edits.set("a", { title: "same", body: "" });
  expect(t.data.get().pending).toBe(0);
});
it("adds items by hand", () => {
  const t = setup([row("p", { kind: "project", title: "Lumen", status: undefined })]);
  const id = t.edits.add({ kind: "task", title: " Call Nadia ", day: "2026-12-31", project: "p" })!;
  expect(t.get(id)).toMatchObject({ title: "Call Nadia", status: "open", scheduled_for: "2026-12-31" });
  expect([...t.data.get().links.values()]).toMatchObject([{ from: id, to: "p", relation: "part_of" }]);
  expect(t.edits.add({ kind: "task", title: "  " })).toBeUndefined();
  const again = t.edits.add({ kind: "task", title: "Call Nadia", project: "p" });
  expect(again).not.toBe(id);
});
it("keeps an item in one project at most", () => {
  const t = setup([row("a"), row("p", { kind: "project" }), row("q", { kind: "project" })]);
  t.edits.assign("a", "p");
  const { undo } = t.edits.assign("a", "q");
  const live = () => [...t.data.get().links.values()].filter((l) => !l.deleted_at).map((l) => l.to);
  expect(live()).toEqual(["q"]);
  undo();
  expect(live()).toEqual(["p"]);
  t.edits.assign("a", null);
  expect(live()).toEqual([]);
});
it("finds a project by name before making a new one", () => {
  const t = setup([row("p", { kind: "project", title: "Lumen" })]);
  expect(t.edits.project("lumen")).toBe("p");
  const id = t.edits.project("Harbor");
  expect(t.get(id)).toMatchObject({ kind: "project", title: "Harbor" });
});
it("deletes, and takes it back", () => {
  const t = setup([row("a")]);
  const { undo } = t.edits.remove(["a"]);
  expect(t.get("a").deleted_at).toBeTruthy();
  undo();
  expect(t.get("a").deleted_at).toBeUndefined();
});
it("a project made by hand is its own, even when another sounds like it", () => {
  const t = setup([row("p", { kind: "project", title: "Home renovation", status: undefined }), row("c", { kind: "project", title: "Shop C", status: undefined })]);
  const home = t.edits.project("Home");
  expect(home).not.toBe("p");
  expect(t.get(home).title).toBe("Home");
  expect(t.edits.project("Coffee shop C")).not.toBe("c");
  expect(t.edits.project(" shop  c ")).toBe("c");
});
