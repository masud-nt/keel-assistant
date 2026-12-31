import { describe, it, expect } from "vitest";
import { applySet, resolveActions, undoOps, type Action, type Entry, type Link, type Op } from "../src/index";
import { NOW, entry, partOf, zone } from "./helpers";

/** Runs actions against a small world and returns the ops, the changes and the world afterwards. */
function run(actions: Action[], entries: Entry[] = [], links: Link[] = [], extra: { photos?: string[]; now?: Date; written?: Date; focusId?: string } = {}) {
  let n = 0;
  const r = resolveActions(actions, { entries, links, zone, now: extra.now ?? NOW, written: extra.written, newId: () => `new${++n}`, cause: "m1", photos: extra.photos, focusId: extra.focusId });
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
  it("a time written into the day still counts", () => {
    const w = run([
      { do: "add", kind: "task", title: "Buy stamps", day: "tomorrow 10:00" },
      { do: "add", kind: "event", title: "Dentist", day: "friday at 8am" },
      { do: "add", kind: "event", title: "Board", day: "friday 9:00", due: "friday" },
      { do: "add", kind: "task", title: "Both", day: "tomorrow 10:00", remind: "tomorrow 9:30" },
      // The same moment twice is a deadline, and "in the morning" is no alarm.
      { do: "add", kind: "task", title: "Submit", day: "tomorrow 14:00", due: "14:00" },
      { do: "add", kind: "task", title: "Call", day: "tomorrow morning" },
    ]);
    expect(w.by("Buy stamps")).toMatchObject({ scheduled_for: "2026-12-31", remind_at: "2026-12-31T10:00:00+06:00" });
    expect(w.by("Dentist").due_at).toBe("2027-01-01T08:00:00+06:00");
    expect(w.by("Board").due_at).toBe("2027-01-01T09:00:00+06:00");
    expect(w.by("Both").remind_at).toBe("2026-12-31T09:30:00+06:00");
    expect(w.by("Submit").due_at).toBe("2026-12-31T14:00:00+06:00");
    expect([w.by("Submit").remind_at, w.by("Call").remind_at]).toEqual([undefined, undefined]);
    expect(w.by("Call").scheduled_for).toBe("2026-12-31");
  });
  it("what is added on a project's page belongs to it, unless another one is named", () => {
    const [a, b, t] = [entry({ kind: "project", title: "A" }), entry({ kind: "project", title: "B" }), entry({ title: "x" })];
    const adds: Action[] = [
      { do: "add", kind: "task", title: "one" },
      { do: "add", kind: "task", title: "two", project: "B" },
      { do: "add", kind: "task", title: "three", project: null },
      { do: "add", kind: "preference", title: "four" },
      { do: "add", kind: "project", title: "five" },
    ];
    const on = (focusId?: string) => {
      const w = run(adds, [a, b, t], [partOf(t, a)], { focusId });
      return ["one", "two", "three", "four", "five"].map((title) => w.projectOf(title));
    };
    expect(on(a.id)).toEqual(["A", "B", undefined, undefined, undefined]);
    expect(on(t.id)).toEqual(["A", "B", undefined, undefined, undefined]);
    expect(on()).toEqual([undefined, "B", undefined, undefined, undefined]);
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
  it("the same title on another day, or with another reminder, is another task", () => {
    const e = entry({ title: "Call mum", scheduled_for: "2026-12-30", remind_at: "2026-12-30T19:00:00+06:00" });
    const w = run([{ do: "add", kind: "task", title: "Call mum", day: "friday" }], [e]);
    expect(w.live.map((x) => x.scheduled_for)).toEqual(["2026-12-30", "2027-01-01"]);
    const pills = run([{ do: "add", kind: "task", title: "Take the pill", remind: "today 14:00" }, { do: "add", kind: "task", title: "Take the pill", remind: "today 21:00" }]);
    expect(pills.live.map((x) => x.remind_at)).toEqual(["2026-12-30T14:00:00+06:00", "2026-12-30T21:00:00+06:00"]);
    // Saying it again, with a time this once, is still the same one. So is naming a new day for something late.
    expect(run([{ do: "add", kind: "task", title: "Call mum", day: "today" }], [e]).live).toHaveLength(1);
    const late = entry({ title: "Send the invoice", scheduled_for: "2026-12-28" });
    expect(run([{ do: "add", kind: "task", title: "Send the invoice", day: "tomorrow" }], [late]).live.map((x) => x.scheduled_for)).toEqual(["2026-12-31"]);
  });
  it("a new project isn't folded into one with a similar name", () => {
    const known = [entry({ kind: "project", title: "Shop C" }), entry({ kind: "project", title: "Home renovation" })];
    const w = run([{ do: "add", kind: "project", title: "Home" }, { do: "add", kind: "task", title: "Print the menu", project: "Coffee shop C" }, { do: "add", kind: "task", title: "Buy paint", project: "renovation" }], known);
    expect(w.projectOf("Print the menu")).toBe("Coffee shop C");
    expect(w.projectOf("Buy paint")).toBe("Home renovation");
    expect(w.live.filter((x) => x.kind === "project").map((x) => x.title)).toEqual(["Shop C", "Home renovation", "Home", "Coffee shop C"]);
  });
  it("an event is on the day it starts, whatever day was named next to it", () => {
    const e = run([{ do: "add", kind: "event", title: "Call", day: "friday", due: "friday 15:00" }]).by("Call");
    expect(e).toMatchObject({ due_at: "2027-01-01T15:00:00+06:00" });
    expect(e.scheduled_for).toBeUndefined();
    const fair = entry({ kind: "event", title: "Fair", scheduled_for: "2027-01-01" });
    const timed = run([{ do: "edit", id: fair.id, due: "10:00" }], [fair]).by("Fair");
    expect([timed.due_at, timed.scheduled_for]).toEqual(["2027-01-01T10:00:00+06:00", undefined]);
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
  // It is 11:00 on Wednesday 30 December.
  it("sets reminders the way people ask for them", () => {
    const remind = (words: string, more: object = {}) => run([{ do: "add", kind: "task", title: "x", remind: words, ...more }]).by("x").remind_at?.slice(0, 16);
    expect(remind("tonight at 9")).toBe("2026-12-30T21:00");
    expect(remind("in 30 minutes")).toBe("2026-12-30T11:30");
    expect(remind("tomorrow at 9")).toBe("2026-12-31T09:00");
    expect(remind("in the morning")).toBe("2026-12-31T09:00");
    // An evening named for today is today's, whichever day the item itself is planned for.
    expect(remind("this evening", { day: "saturday" })).toBe("2026-12-30T18:00");
    expect(remind("evening", { day: "saturday" })).toBe("2027-01-02T18:00");
  });
  it("a reminder without a time rings in the morning, or later today", () => {
    const remind = (words: string, now: string) => run([{ do: "add", kind: "task", title: "x", remind: words }], [], [], { now: new Date(now) }).by("x").remind_at?.slice(0, 16);
    expect(remind("tomorrow", "2026-12-30T11:00:00+06:00")).toBe("2026-12-31T09:00");
    expect(remind("today", "2026-12-30T07:10:00+06:00")).toBe("2026-12-30T09:00");
    expect(remind("today", "2026-12-30T11:10:00+06:00")).toBe("2026-12-30T15:00");
    expect(remind("today", "2026-12-30T22:10:00+06:00")).toBe("2026-12-31T09:00");
  });
  it("an hour that repeats is not moved to the evening because it has passed today", () => {
    const w = run([{ do: "add", kind: "task", title: "Vitamins", repeat: "daily", remind: "at 8" }, { do: "add", kind: "task", title: "Once", remind: "at 8" }]);
    expect([w.by("Vitamins").remind_at, w.by("Once").remind_at]).toEqual(["2026-12-31T08:00:00+06:00", "2026-12-30T20:00:00+06:00"]);
  });
  it("counts back from when something starts", () => {
    const remind = (words: string, due = "friday 17:00") => run([{ do: "add", kind: "event", title: "x", due, remind: words }]).by("x").remind_at?.slice(0, 16);
    expect(remind("15 minutes before")).toBe("2027-01-01T16:45");
    expect(remind("an hour before")).toBe("2027-01-01T16:00");
    expect(remind("a day before")).toBe("2026-12-31T17:00");
    expect(remind("the day before", "friday")).toBe("2026-12-31T09:00");
    expect(remind("on the day")).toBe("2027-01-01T09:00");
    // It is 11:00. Too late for the full quarter of an hour, so right away.
    expect(remind("15 minutes before", "today 11:10")).toBe("2026-12-30T11:01");
  });
  it("says which words it couldn't read as a time, instead of dropping them", () => {
    const { changes, by } = run([{ do: "add", kind: "task", title: "Call Nadia", day: "friday", remind: "when she lands" }]);
    expect(changes[0]).toMatchObject({ op: "created", unread: { remind: "when she lands" } });
    expect(by("Call Nadia").remind_at).toBeUndefined();
    const t = entry({ title: "Deck" });
    const r = run([{ do: "edit", id: t.id, remind: "when she lands" }], [t]);
    expect([r.ops, r.changes]).toEqual([[], [expect.objectContaining({ op: "updated", title: "Deck", unread: { remind: "when she lands" } })]]);
    expect(undoOps(r.changes, { entries: [t], links: [] }, NOW.toISOString())).toEqual([]);
    expect(run([{ do: "add", kind: "task", title: "x", day: "friday" }]).changes[0].unread).toBeUndefined();
  });
  it("counts days from when something was written, not from when it could be answered", () => {
    const late = { written: new Date("2026-12-30T23:30:00+06:00"), now: new Date("2026-12-31T07:00:00+06:00") };
    const w = run([{ do: "add", kind: "task", title: "Call the bank", day: "tomorrow", remind: "tomorrow at 9" }, { do: "add", kind: "task", title: "Oven", remind: "in 30 minutes" }], [], [], late);
    expect(w.by("Call the bank")).toMatchObject({ scheduled_for: "2026-12-31", remind_at: "2026-12-31T09:00:00+06:00", created_at: late.now.toISOString() });
    // Its time has passed while it waited, so it rings right away.
    expect(w.by("Oven").remind_at).toBe("2026-12-31T07:01:00+06:00");
    const t = entry({ title: "Deck" });
    expect(run([{ do: "done", id: t.id }], [t], [], late).by("Deck").attrs?.done_at).toBe(late.written.toISOString());
  });
  it("a yearly item starts on the day that was given and remembers it", () => {
    const w = run([{ do: "add", kind: "task", title: "Renew insurance", day: "10 march", repeat: "yearly" }, { do: "add", kind: "event", title: "Tania's birthday", due: "10 march", repeat: "yearly" }]);
    expect(w.by("Renew insurance")).toMatchObject({ scheduled_for: "2027-03-10", attrs: { repeat: "yearly:03-10" } });
    expect(w.by("Tania's birthday").due_at).toBe("2027-03-10T23:59:00+06:00");
  });
});

describe("edit, done, drop, delete", () => {
  it("changes only what was asked and records before and after", () => {
    const e = entry({ title: "Call", scheduled_for: "2026-12-30", priority: "low", body: "a" });
    const w = run([{ do: "edit", id: e.id, day: "2027-01-02", note: "b" }], [e]);
    expect(w.by("Call")).toMatchObject({ scheduled_for: "2027-01-02", priority: "low", body: "a\nb" });
    expect(w.changes[0]).toMatchObject({ op: "rescheduled", before: { scheduled_for: "2026-12-30", body: "a" }, after: { scheduled_for: "2027-01-02", body: "a\nb" } });
  });
  it("a time written into the day still counts when something moves", () => {
    const [call, deck] = [entry({ kind: "event", title: "Call", due_at: "2026-12-30T15:00:00+06:00" }), entry({ title: "Deck", scheduled_for: "2026-12-30" })];
    const w = run([{ do: "edit", id: call.id, day: "tomorrow 16:00" }, { do: "edit", id: deck.id, day: "friday 10:00" }], [call, deck]);
    expect(w.by("Call").due_at).toBe("2026-12-31T16:00:00+06:00");
    expect(w.by("Deck")).toMatchObject({ scheduled_for: "2027-01-01", remind_at: "2027-01-01T10:00:00+06:00" });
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
  it("a reminder moves with the day it belongs to, and only with that", () => {
    const remind = (p: Partial<Entry>, a: Partial<Extract<Action, { do: "edit" }>>) => {
      const e = entry({ title: "x", ...p });
      return run([{ do: "edit", id: e.id, ...a }], [e]).by("x").remind_at;
    };
    const friday = { due_at: "2027-01-01T17:00:00+06:00", remind_at: "2027-01-01T15:00:00+06:00" };
    // Planning work on something doesn't move its deadline, so neither the warning before that.
    expect(remind(friday, { day: "tomorrow" })).toBe("2027-01-01T15:00:00+06:00");
    expect(remind({ ...friday, scheduled_for: "2026-12-30" }, { day: "tomorrow" })).toBe("2027-01-01T15:00:00+06:00");
    expect(remind({ ...friday, scheduled_for: "2026-12-30" }, { due: "saturday 17:00" })).toBe("2027-01-02T15:00:00+06:00");
    // A plan and its reminder go together, and so does an item that is nothing but a reminder.
    expect(remind({ scheduled_for: "2026-12-30", remind_at: "2026-12-30T16:00:00+06:00" }, { day: "friday" })).toBe("2027-01-01T16:00:00+06:00");
    expect(remind({ remind_at: "2026-12-31T09:00:00+06:00" }, { day: "friday" })).toBe("2027-01-01T09:00:00+06:00");
    expect(remind({ remind_at: "2026-12-31T09:00:00+06:00" }, { due: "friday 17:00" })).toBe("2026-12-31T09:00:00+06:00");
  });
  it("a reminder that would land in the past rings later that day", () => {
    const e = entry({ title: "x", scheduled_for: "2027-01-01", remind_at: "2027-01-01T09:00:00+06:00" });
    expect(run([{ do: "edit", id: e.id, day: "today" }], [e]).by("x").remind_at).toBe("2026-12-30T12:00:00+06:00");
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
    const c = entry({ kind: "project", title: "C" });
    expect(run([{ do: "photo", n: 1, title: "Whiteboard" }], [img, c], [], { photos: [img.id], focusId: c.id }).projectOf("Whiteboard")).toBe("C");
  });
});

describe("undo", () => {
  const undo = (entries: Entry[], links: Link[], actions: Action[], between?: (e: Entry[]) => Entry[]) => {
    let n = 0;
    const r = resolveActions(actions, { entries, links, zone, now: NOW, newId: () => `new${++n}`, cause: "m1" });
    const mid = play(entries, links, r.ops);
    const now = between ? between(mid.all) : mid.all;
    return play(now, mid.links, undoOps(r.changes, { entries: now, links: mid.links }, NOW.toISOString()));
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
  it("puts deadlines and reminders back after the server has written them its own way", () => {
    const e = entry({ title: "x", due_at: "2026-12-30T17:00:00+06:00", remind_at: "2026-12-30T16:00:00+06:00" });
    const synced = (es: Entry[]) => es.map((x) => ({ ...x, due_at: new Date(x.due_at!).toISOString(), remind_at: new Date(x.remind_at!).toISOString() }));
    const w = undo([e], [], [{ do: "edit", id: e.id, due: "friday 17:00" }], synced);
    expect(w.by("x")).toMatchObject({ due_at: e.due_at, remind_at: e.remind_at });
  });
  it("leaves an item in the project the user has moved it to since", () => {
    const [a, b, c, t] = [entry({ kind: "project", title: "A" }), entry({ kind: "project", title: "B" }), entry({ kind: "project", title: "C" }), entry({ title: "x" })];
    const all = [a, b, c, t];
    const w = run([{ do: "edit", id: t.id, project: "B" }], all, [partOf(t, a)]);
    expect(w.projectOf("x")).toBe("B");
    const back = (links: Link[]) => play(all, links, undoOps(w.changes, { entries: all, links }, NOW.toISOString()));
    expect(back(w.links).projectOf("x")).toBe("A");
    // By hand to C: the link to B is gone and there is one to C.
    const byHand = back([...w.links.map((l) => ({ ...l, deleted_at: "2026-12-30T05:00:01.000Z" })), partOf(t, c)]);
    expect(byHand.projectOf("x")).toBe("C");
    expect(byHand.links.filter((l) => !l.deleted_at)).toHaveLength(1);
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

it("knows a task by its deadline, also when it is planned for another day", () => {
  const deck = entry({ title: "Prepare investor deck", scheduled_for: "2027-01-02", due_at: "2027-01-05T18:00:00+06:00" });
  const w = run([{ do: "add", kind: "task", title: "Prepare investor deck", due: "tuesday 18:00" }], [deck]);
  expect(w.live).toHaveLength(1);
  expect(w.by("Prepare investor deck").scheduled_for).toBe("2027-01-02");
});
it("means the item on screen when it is named again there", () => {
  const deck = entry({ title: "Prepare investor deck", scheduled_for: "2027-01-02" });
  const w = run([{ do: "add", kind: "task", title: "Prepare investor deck", remind: "tomorrow 10:00" }], [deck], [], { focusId: deck.id });
  expect(w.live).toHaveLength(1);
  expect(w.by("Prepare investor deck")).toMatchObject({ id: deck.id, remind_at: "2026-12-31T10:00:00+06:00" });
});
