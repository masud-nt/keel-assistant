import { describe, it, expect } from "vitest";
import { readAction } from "../../src/engine/actions";

const refs = ["id1", "id2", "id3"];
const read = (raw: unknown) => readAction(raw, refs);

describe("readAction", () => {
  it("reads an add with every field", () => {
    const raw = { do: "add", kind: "task", title: " Send deck ", project: "B", day: "2026-12-31", due: "2026-12-31T17:00", remind: "2026-12-31T16:30", priority: "high", note: "n", repeat: "daily", people: ["Rafi"], status: "waiting" };
    expect(read(raw)).toEqual([{ ...raw, title: "Send deck" }]);
  });
  it("turns item numbers into ids, however they are written", () => {
    expect(read({ do: "done", ref: 2 })).toEqual([{ do: "done", id: "id2" }]);
    expect(read({ do: "done", ref: "[3]" })).toEqual([{ do: "done", id: "id3" }]);
    expect(read({ do: "drop", refs: [1, 2] })).toEqual([{ do: "drop", id: "id1" }, { do: "drop", id: "id2" }]);
    for (const ref of ["1, 3", "[1] and [3]", "1 and 3", "#1 #3", ["1", "[3]"]]) expect(read({ do: "done", ref }), String(ref)).toEqual([{ do: "done", id: "id1" }, { do: "done", id: "id3" }]);
  });
  it("rejects a number that isn't in the list", () => {
    expect(read({ do: "done", ref: 9 })).toEqual([]);
    expect(read({ do: "edit", day: "2026-12-31" })).toEqual([]);
  });
  it("accepts the other words models use", () => {
    expect(read({ do: "create", kind: "todo", title: "x", deadline: "2026-12-31", notes: "n", person: "Rafi" })).toEqual([{ do: "add", kind: "todo", title: "x", due: "2026-12-31", note: "n", people: ["Rafi"] }]);
    expect(read({ action: "complete", ref: 1 })).toEqual([{ do: "done", id: "id1" }]);
    expect(read({ do: "update", ref: 1, scheduled_for: "2026-12-31" })).toEqual([{ do: "edit", id: "id1", day: "2026-12-31" }]);
    expect(read({ kind: "idea", title: "x" })).toEqual([{ do: "add", kind: "idea", title: "x" }]);
  });
  it("keeps null in an edit (clear it) and drops it in an add", () => {
    expect(read({ do: "edit", ref: 1, day: null, project: null })).toEqual([{ do: "edit", id: "id1", day: null, project: null }]);
    expect(read({ do: "add", kind: "task", title: "x", day: null, project: "" })).toEqual([{ do: "add", kind: "task", title: "x" }]);
  });
  it("drops values it can't use, not the action", () => {
    expect(read({ do: "add", title: "x", priority: "very", people: [1, "Rafi", ""], status: "done", day: 5 })).toEqual([{ do: "add", kind: "task", title: "x", people: ["Rafi"] }]);
  });
  it("rejects what isn't an action", () => {
    for (const raw of [null, 5, "x", [], {}, { do: "explode" }, { do: "add" }, { do: "add", title: "" }]) expect(read(raw)).toEqual([]);
  });
  it("reads planning, checklist, brief and photo lines", () => {
    expect(read({ do: "suggest", ref: 1, day: "2026-12-31", why: "less busy" })).toEqual([{ do: "suggest", id: "id1", day: "2026-12-31", why: "less busy" }]);
    expect(read({ do: "suggest", ref: 1, drop: true })).toEqual([{ do: "suggest", id: "id1", drop: true }]);
    expect(read({ do: "suggest", ref: 1 })).toEqual([]);
    expect(read({ do: "step", title: "Write copy" })).toEqual([{ do: "step", title: "Write copy" }]);
    expect(read({ do: "top", refs: [2, 9, 1] })).toEqual([{ do: "top", ids: ["id2", "id1"] }]);
    expect(read({ do: "photo", title: "Whiteboard", text: "a\nb" })).toEqual([{ do: "photo", n: 1, title: "Whiteboard", text: "a\nb" }]);
  });
  it("reads the pieces of UI it can draw", () => {
    const show = (raw: object) => (read(raw)[0] as { block: unknown } | undefined)?.block;
    expect(show({ show: "list", title: "Late", refs: [1, 3] })).toEqual({ type: "list", title: "Late", ids: ["id1", "id3"] });
    expect(show({ do: "show", type: "choices", options: ["Yes", "No"] })).toEqual({ type: "choices", options: ["Yes", "No"] });
    expect(show({ show: "table", columns: ["A", "B"], rows: [["x", 1], ["y"]] })).toEqual({ type: "table", columns: ["A", "B"], rows: [["x", "1"], ["y", ""]] });
    expect(show({ show: "chart", title: "t", data: [["A", 3], { label: "B", value: "5" }] })).toEqual({ type: "chart", title: "t", bars: [{ label: "A", value: 3 }, { label: "B", value: 5 }] });
    expect(show({ show: "stats", items: [["Open", 4]] })).toEqual({ type: "stats", items: [{ label: "Open", value: "4" }] });
    expect(show({ show: "timeline", items: [{ when: "Jan", text: "Beta" }] })).toEqual({ type: "timeline", items: [{ when: "Jan", text: "Beta" }] });
    expect(show({ show: "checklist", items: ["a", "b"] })).toEqual({ type: "checklist", items: ["a", "b"] });
    expect(show({ show: "list", refs: [] })).toBeUndefined();
    expect(show({ show: "hologram" })).toBeUndefined();
  });
});

describe("the brief and Keel's settings", () => {
  it("reads both", () => {
    expect(read({ do: "edit", ref: 1, brief: true })).toEqual([{ do: "edit", id: "id1", brief: true }]);
    expect(read({ do: "add", kind: "task", title: "x", brief: "true" })).toEqual([{ do: "add", kind: "task", title: "x", brief: true }]);
    for (const brief of ["daily", "every day", "08:00", "yes"]) expect(read({ do: "edit", ref: 1, brief }), brief).toEqual([{ do: "edit", id: "id1", brief: true }]);
    expect(read({ do: "edit", ref: 1, brief: "off" })).toEqual([{ do: "edit", id: "id1", brief: false }]);
    expect(read({ do: "settings", brief: "9:00" })).toEqual([{ do: "settings", brief: "9:00" }]);
    expect(read({ do: "set", review: "off" })).toEqual([{ do: "settings", review: "off" }]);
  });
  it("without a time there is nothing to set", () => expect(read({ do: "settings" })).toEqual([]));
});

describe("what isn't built in", () => {
  it("own facts are read wherever the model puts them", () => {
    expect(read({ do: "add", kind: "person", title: "Karim", fields: { phone: "017" } })).toEqual([{ do: "add", kind: "person", title: "Karim", fields: { phone: "017" } }]);
    expect(read({ do: "add", kind: "person", title: "Karim", phone: "017", email: "k@x.co", role: "CEO" })).toEqual([{ do: "add", kind: "person", title: "Karim", role: "CEO", fields: { phone: "017", email: "k@x.co" } }]);
    expect(read({ do: "edit", ref: 1, fields: { phone: null, nested: { a: 1 }, on: true } })).toEqual([{ do: "edit", id: "id1", fields: { phone: null } }]);
  });
  it("things that go on", () => {
    expect(read({ do: "add", kind: "timer", title: "Eggs", timer: "6 minutes" })).toEqual([{ do: "add", kind: "timer", title: "Eggs", timer: "6 minutes" }]);
    expect(read({ do: "add", kind: "habit", title: "Napa", check: "after dinner" })).toEqual([{ do: "add", kind: "habit", title: "Napa", check: ["after dinner"] }]);
    expect(read({ do: "add", kind: "habit", title: "Coffee", counter: true })).toEqual([{ do: "add", kind: "habit", title: "Coffee", counter: "now" }]);
    expect(read({ do: "add", kind: "expense", title: "Lunch", log: true, value: 120 })).toEqual([{ do: "add", kind: "expense", title: "Lunch", log: "", value: 120 }]);
    expect(read({ do: "tick", ref: 2, value: 80 })).toEqual([{ do: "tick", id: "id2", value: 80 }]);
    expect(read({ do: "tick", ref: 2, slot: "dinner", value: "skipped" })).toEqual([{ do: "tick", id: "id2", value: "skipped", slot: "dinner" }]);
  });
  it("deadlines and endless work", () => {
    expect(read({ do: "edit", ref: 1, deadline: "fixed", ongoing: true })).toEqual([{ do: "edit", id: "id1", deadline: "fixed", ongoing: true }]);
    expect(read({ do: "edit", ref: 1, deadline: "friday" })).toEqual([{ do: "edit", id: "id1", due: "friday" }]);
  });
});
