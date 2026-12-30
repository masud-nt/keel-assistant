import { describe, it, expect } from "vitest";
import { applySet, resolveActions, undoOps, type Action, type Entry, type Link, type Op } from "../src/index";
import { NOW, entry, partOf, zone } from "./helpers";

/** Runs actions against a small world and returns the ops, the changes and the world afterwards. */
function run(actions: Action[], entries: Entry[] = [], links: Link[] = [], extra: { photos?: string[]; now?: Date } = {}) {
  let n = 0;
  const r = resolveActions(actions, { entries, links, zone, now: extra.now ?? NOW, newId: () => `new${++n}`, cause: "m1", photos: extra.photos });
  const after = play(entries, links, r.ops);
  return { ...r, ...after };
}
function play(entries: Entry[], links: Link[], ops: Op[]) {
  const e = new Map(entries.map((x) => [x.id, x]));
  const l = new Map(links.map((x) => [x.id, x]));
  for (const op of ops) {
    if (op.t === "entry") e.set(op.id, applySet(e.get(op.id), op.id, op.set, op.at));
    if (op.t === "link") l.set(op.id, { id: op.id, from: op.from, to: op.to, relation: op.relation, ...(op.deleted ? { deleted_at: op.at } : {}) });
  }
  const live = [...e.values()].filter((x) => !x.deleted_at);
  const by = (title: string) => live.find((x) => x.title === title)!;
  const projectOf = (title: string) => {
    const link = [...l.values()].find((x) => !x.deleted_at && x.relation === "part_of" && x.from === by(title).id);
    return link && e.get(link.to)?.title;
  };
  return { all: [...e.values()], live, by, projectOf, links: [...l.values()] };
}

describe("add", () => {
  it("creates a task with its project, dates and details", () => {
    const w = run([{ do: "add", kind: "task", title: "Send the deck", project: "Startup A", due: "2026-12-31T17:00", remind: "2026-12-31T16:30", day: "2026-12-30", priority: "high", note: "Numbers first", people: ["Rafi"] }]);
    expect(w.by("Send the deck")).toMatchObject({
      kind: "task", status: "open", priority: "high", body: "Numbers first", scheduled_for: "2026-12-30",
      due_at: "2026-12-31T17:00:00+06:00", remind_at: "2026-12-31T16:30:00+06:00", attrs: { people: ["Rafi"] }, source_message: "m1",
    });
    expect(w.projectOf("Send the deck")).toBe("Startup A");
    expect(w.changes.map((c) => [c.op, c.kind, c.title, c.project])).toEqual([
      ["created", "project", "Startup A", undefined],
      ["created", "task", "Send the deck", "Startup A"],
    ]);
  });
  it("puts a time on the day given next to it", () => {
    const w = run([{ do: "add", kind: "event", title: "Meet Tania", day: "next monday", due: "15:00" }, { do: "add", kind: "task", title: "Call", day: "tomorrow", remind: "9am" }]);
    expect(w.by("Meet Tania").due_at).toBe("2027-01-04T15:00:00+06:00");
    expect(w.by("Call").remind_at).toBe("2026-12-31T09:00:00+06:00");
  });
  it("a deadline without a time means the end of that day", () => {
    expect(run([{ do: "add", kind: "task", title: "x", due: "2026-12-31" }]).by("x").due_at).toBe("2026-12-31T23:59:00+06:00");
  });
  it("uses an existing project under another name, and one new project for several items", () => {
    const b = entry({ kind: "project", title: "Company B" });
    const w = run([
      { do: "add", kind: "task", title: "one", project: "B" },
      { do: "add", kind: "task", title: "two", project: "Zenith" },
      { do: "add", kind: "task", title: "three", project: "zenith" },
    ], [b]);
    expect([w.projectOf("one"), w.projectOf("two"), w.projectOf("three")]).toEqual(["Company B", "Zenith", "Zenith"]);
    expect(w.live.filter((e) => e.kind === "project")).toHaveLength(2);
  });
  it("updates an open item with the same title instead of duplicating it", () => {
    const e = entry({ title: "Send the deck" });
    const w = run([{ do: "add", kind: "task", title: "send deck", day: "2026-12-31" }], [e]);
    expect(w.live).toHaveLength(1);
    expect(w.by("Send the deck").scheduled_for).toBe("2026-12-31");
    expect(w.changes[0]).toMatchObject({ op: "rescheduled", entry_id: e.id });
  });
  it("adds new facts to a known person or project", () => {
    const p = entry({ kind: "person", title: "Rafi Ahmed", body: "Runs shipping" });
    const w = run([{ do: "add", kind: "person", title: "Rafi", note: "Prefers calls" }], [p]);
    expect(w.live).toHaveLength(1);
    expect(w.live[0].body).toBe("Runs shipping\nPrefers calls");
  });
  it("only tasks get an open status; ideas and events don't", () => {
    const w = run([{ do: "add", kind: "idea", title: "i" }, { do: "add", kind: "event", title: "call", due: "2026-12-31T10:00" }, { do: "add", kind: "invoice", title: "inv", due: "2026-12-31" }]);
    expect(w.by("i").status).toBeUndefined();
    expect(w.by("call").status).toBeUndefined();
    expect(w.by("inv").status).toBe("open");
  });
  it("keeps a waiting item waiting", () => {
    expect(run([{ do: "add", kind: "task", title: "contract", status: "waiting", people: ["Karim"] }]).by("contract").status).toBe("waiting");
  });
  it("pins a repeat to its start day", () => {
    const w = run([{ do: "add", kind: "task", title: "standup", day: "2027-01-04", repeat: "weekly" }]);
    expect(w.by("standup").attrs).toEqual({ repeat: "weekly:mon" });
  });
  it("gives a repeating item with no day its first one", () => {
    expect(run([{ do: "add", kind: "task", title: "gym", repeat: "weekly:thu" }]).by("gym").scheduled_for).toBe("2026-12-31");
    expect(run([{ do: "add", kind: "task", title: "journal", repeat: "daily" }]).by("journal").scheduled_for).toBe("2026-12-30");
  });
  it("ignores dates that don't exist and blank titles", () => {
    const w = run([{ do: "add", kind: "task", title: "x", day: "2026-02-30", due: "soon" }, { do: "add", kind: "task", title: "  " }]);
    expect(w.live).toHaveLength(1);
    expect(w.by("x").scheduled_for).toBeUndefined();
    expect(w.by("x").due_at).toBeUndefined();
  });
  it("reads the clock as local time even when the model adds a Z", () => {
    expect(run([{ do: "add", kind: "task", title: "x", due: "2026-12-31T17:00:00Z" }]).by("x").due_at).toBe("2026-12-31T17:00:00+06:00");
  });
  it("moves a reminder that has just passed to the next day", () => {
    expect(run([{ do: "add", kind: "task", title: "x", remind: "2026-12-30T09:00" }]).by("x").remind_at).toBe("2026-12-31T09:00:00+06:00");
  });
});

describe("edit, done, drop, delete", () => {
  it("changes only what was asked and records before and after", () => {
    const e = entry({ title: "Call", scheduled_for: "2026-12-30", priority: "low", body: "a" });
    const w = run([{ do: "edit", id: e.id, day: "2027-01-02", note: "b" }], [e]);
    expect(w.by("Call")).toMatchObject({ scheduled_for: "2027-01-02", priority: "low", body: "a\nb" });
    expect(w.changes[0]).toMatchObject({ op: "rescheduled", before: { scheduled_for: "2026-12-30", body: "a" }, after: { scheduled_for: "2027-01-02", body: "a\nb" } });
  });
  it("clears a field with null", () => {
    const e = entry({ title: "x", scheduled_for: "2026-12-30", due_at: "2026-12-30T17:00:00+06:00" });
    const w = run([{ do: "edit", id: e.id, day: null, due: null }], [e]);
    expect(w.by("x").scheduled_for).toBeUndefined();
    expect(w.by("x").due_at).toBeUndefined();
  });
  it("moving the day of an item also moves a reminder that belonged to the old day", () => {
    const e = entry({ title: "x", due_at: "2026-12-30T17:00:00+06:00", remind_at: "2026-12-30T16:00:00+06:00" });
    const w = run([{ do: "edit", id: e.id, due: "2027-01-02T17:00" }], [e]);
    expect(w.by("x").remind_at).toBe("2027-01-02T16:00:00+06:00");
  });
  it("moves an item to another project, or out of one", () => {
    const [a, b, t] = [entry({ kind: "project", title: "A" }), entry({ kind: "project", title: "B" }), entry({ title: "x" })];
    expect(run([{ do: "edit", id: t.id, project: "B" }], [a, b, t], [partOf(t, a)]).projectOf("x")).toBe("B");
    expect(run([{ do: "edit", id: t.id, project: null }], [a, b, t], [partOf(t, a)]).projectOf("x")).toBeUndefined();
  });
  it("skips edits that change nothing and unknown items", () => {
    const e = entry({ title: "x", priority: "high" });
    const w = run([{ do: "edit", id: e.id, priority: "high" }, { do: "done", id: "nope" }], [e]);
    expect(w.ops).toEqual([]);
    expect(w.changes).toEqual([]);
  });
  it("finishes, drops and deletes", () => {
    const [a, b, c] = [entry({ title: "a" }), entry({ title: "b" }), entry({ kind: "note", title: "c" })];
    const w = run([{ do: "done", id: a.id }, { do: "drop", id: b.id }, { do: "delete", id: c.id }], [a, b, c]);
    expect(w.by("a")).toMatchObject({ status: "done", attrs: { done_at: NOW.toISOString() } });
    expect(w.by("b").status).toBe("dropped");
    expect(w.live.map((e) => e.title)).toEqual(["a", "b"]);
    expect(w.changes.map((c) => c.op)).toEqual(["completed", "dropped", "deleted"]);
  });
  it("finishing a repeating item moves it on", () => {
    const e = entry({ title: "x", scheduled_for: "2026-12-30", attrs: { repeat: "daily" } });
    const w = run([{ do: "done", id: e.id }], [e]);
    expect(w.by("x")).toMatchObject({ status: "open", scheduled_for: "2026-12-31" });
    expect(w.changes[0].op).toBe("completed");
  });
});

describe("photos", () => {
  it("names the photo and attaches it to what the message created", () => {
    const img = entry({ kind: "image", title: "Photo", attrs: { file: { key: "k" } } });
    const w = run([{ do: "photo", n: 1, title: "Broken staff picks page", text: "404 Not found" }, { do: "add", kind: "task", title: "Fix page", project: "TechStudio" }], [img], [], { photos: [img.id] });
    expect(w.by("Broken staff picks page")).toMatchObject({ body: "404 Not found", attrs: { file: { key: "k" } } });
    expect(w.links).toContainEqual(expect.objectContaining({ from: img.id, to: w.by("Fix page").id, relation: "attached_to" }));
  });
  it("attaches the photo even when the model says nothing about it", () => {
    const img = entry({ kind: "image", title: "Photo" });
    const t = entry({ title: "Existing" });
    const w = run([{ do: "edit", id: t.id, note: "see photo" }], [img, t], [], { photos: [img.id] });
    expect(w.links).toContainEqual(expect.objectContaining({ from: img.id, to: t.id, relation: "attached_to" }));
  });
  it("files a photo on its own under a project", () => {
    const img = entry({ kind: "image", title: "Photo" });
    const w = run([{ do: "photo", n: 1, title: "Whiteboard", project: "B" }], [img], [], { photos: [img.id] });
    expect(w.projectOf("Whiteboard")).toBe("B");
  });
});

describe("undo", () => {
  const undo = (entries: Entry[], links: Link[], actions: Action[], between?: (e: Entry[]) => Entry[]) => {
    let n = 0;
    const r = resolveActions(actions, { entries, links, zone, now: NOW, newId: () => `new${++n}`, cause: "m1" });
    const mid = play(entries, links, r.ops);
    const now = between ? between(mid.all) : mid.all;
    return play(now, mid.links, undoOps(r.changes, now, NOW.toISOString()));
  };
  it("puts everything back", () => {
    const e = entry({ title: "x", scheduled_for: "2026-12-30", body: "a", attrs: { k: 1 } });
    const p = entry({ kind: "project", title: "B" });
    const w = undo([e, p], [], [{ do: "add", kind: "task", title: "new", project: "C" }, { do: "edit", id: e.id, day: null, note: "b", project: "B" }, { do: "done", id: e.id }]);
    expect(w.live.map((x) => x.title).sort()).toEqual(["B", "x"]);
    expect(w.by("x")).toMatchObject({ scheduled_for: "2026-12-30", body: "a", status: "open", attrs: { k: 1 } });
    expect(w.by("x").attrs).toEqual({ k: 1 });
    expect(w.projectOf("x")).toBeUndefined();
  });
  it("restores a deleted item", () => {
    const e = entry({ kind: "note", title: "x" });
    expect(undo([e], [], [{ do: "delete", id: e.id }]).live.map((x) => x.title)).toEqual(["x"]);
  });
  it("leaves alone what the user changed afterwards", () => {
    const e = entry({ title: "x", scheduled_for: "2026-12-30", priority: "low" });
    const w = undo([e], [], [{ do: "edit", id: e.id, day: "2027-01-01", priority: "high" }], (es) => es.map((x) => ({ ...x, scheduled_for: "2027-01-05" })));
    expect(w.by("x")).toMatchObject({ scheduled_for: "2027-01-05", priority: "low" });
  });
});

describe("moving things", () => {
  it("a new time keeps the day", () => {
    const e = entry({ kind: "event", title: "Call", due_at: "2027-01-04T15:00:00+06:00" });
    expect(run([{ do: "edit", id: e.id, due: "16:00" }], [e]).by("Call").due_at).toBe("2027-01-04T16:00:00+06:00");
    const t = entry({ title: "Deck", scheduled_for: "2027-01-02" });
    expect(run([{ do: "edit", id: t.id, remind: "10:00" }], [t]).by("Deck").remind_at).toBe("2027-01-02T10:00:00+06:00");
  });
  it("a reminder for something late rings today", () => {
    const t = entry({ title: "Invoice", scheduled_for: "2026-12-20" });
    expect(run([{ do: "edit", id: t.id, remind: "16:00" }], [t]).by("Invoice").remind_at).toBe("2026-12-30T16:00:00+06:00");
  });
  it("'due saturday' moves the plan of an item that never had a deadline", () => {
    const e = entry({ title: "Costs", scheduled_for: "2026-12-30" });
    const w = run([{ do: "edit", id: e.id, due: "saturday" }], [e]).by("Costs");
    expect([w.scheduled_for, w.due_at]).toEqual(["2027-01-02", undefined]);
  });
  it("so does a day between the plan and the deadline", () => {
    const e = entry({ title: "Deck", scheduled_for: "2027-01-02", due_at: "2027-01-05T18:00:00+06:00" });
    expect(run([{ do: "edit", id: e.id, due: "monday" }], [e]).by("Deck")).toMatchObject({ scheduled_for: "2027-01-04", due_at: "2027-01-05T18:00:00+06:00" });
  });
  it("but a time, a later day, an earlier day or no plan makes it a deadline", () => {
    const timed = entry({ title: "a", scheduled_for: "2026-12-30" });
    expect(run([{ do: "edit", id: timed.id, due: "saturday 17:00" }], [timed]).by("a")).toMatchObject({ scheduled_for: "2026-12-30", due_at: "2027-01-02T17:00:00+06:00" });
    const dated = entry({ title: "b", scheduled_for: "2026-12-30", due_at: "2027-01-01T23:59:00+06:00" });
    expect(run([{ do: "edit", id: dated.id, due: "saturday" }], [dated]).by("b")).toMatchObject({ scheduled_for: "2026-12-30", due_at: "2027-01-02T23:59:00+06:00" });
    const sooner = entry({ title: "d", scheduled_for: "2027-01-04", due_at: "2027-01-05T18:00:00+06:00" });
    expect(run([{ do: "edit", id: sooner.id, due: "friday" }], [sooner]).by("d").due_at).toBe("2027-01-01T23:59:00+06:00");
    const loose = entry({ title: "c" });
    expect(run([{ do: "edit", id: loose.id, due: "saturday" }], [loose]).by("c").due_at).toBe("2027-01-02T23:59:00+06:00");
  });
});
