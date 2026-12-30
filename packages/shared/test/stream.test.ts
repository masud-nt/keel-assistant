import { describe, it, expect } from "vitest";
import { createEventReader, encodeEvent, idFromBytes, summarise, type StreamEvent } from "../src/index";

describe("event stream", () => {
  const events: StreamEvent[] = [{ e: "action", action: { do: "done", id: "x" } }, { e: "text", d: "Done.\nTwo left \"ü\"" }, { e: "done", model: "m" }];
  it("survives being cut anywhere", () => {
    const wire = events.map(encodeEvent).join("");
    for (let size = 1; size < 12; size++) {
      const got: StreamEvent[] = [];
      const reader = createEventReader((e) => got.push(e));
      for (let i = 0; i < wire.length; i += size) reader.push(wire.slice(i, i + size));
      reader.end();
      expect(got).toEqual(events);
    }
  });
  it("ignores comments and broken lines, and reads a last event without its blank line", () => {
    const got: StreamEvent[] = [];
    const reader = createEventReader((e) => got.push(e));
    reader.push(": keep-alive\n\ndata: {oops\n\n" + encodeEvent(events[0]).trimEnd());
    reader.end();
    expect(got).toEqual([events[0]]);
  });
});

describe("idFromBytes", () => {
  it("makes 20 lowercase characters that start with a letter", () => {
    const id = idFromBytes(new Uint8Array(20).fill(255));
    expect(id).toMatch(/^[a-z][a-z0-9]{19}$/);
    expect(idFromBytes(new Uint8Array(20))).toBe("a".repeat(20));
  });
});

describe("summarise", () => {
  it("says what changed in one line", () => {
    expect(
      summarise([
        { op: "created", kind: "project", title: "B" },
        { op: "created", kind: "task", title: "x", project: "B" },
        { op: "created", kind: "task", title: "y", project: "B" },
        { op: "created", kind: "idea", title: "z" },
        { op: "rescheduled" },
        { op: "completed" },
      ]),
    ).toBe("Saved 2 tasks to B and an idea, moved 1, finished 1");
    expect(summarise([{ op: "completed" }])).toBe("Finished 1");
    expect(summarise([])).toBe("");
  });
});
