import { describe, it, expect } from "vitest";
import { EntryInput, EntryPatch } from "../src/index";

describe("EntryInput", () => {
  it("accepts minimal {kind:'idea', title:'x'}", () => {
    expect(EntryInput.safeParse({ kind: "idea", title: "x" }).success).toBe(true);
  });
  it('rejects status "closed"', () => {
    expect(EntryInput.safeParse({ kind: "task", title: "x", status: "closed" }).success).toBe(false);
  });
  it('rejects scheduled_for "2026-1-5"', () => {
    expect(EntryInput.safeParse({ kind: "task", title: "x", scheduled_for: "2026-1-5" }).success).toBe(false);
  });
  it("accepts attrs {a:{b:[1,null,'ü😀']}}", () => {
    const r = EntryInput.safeParse({ kind: "note", title: "x", attrs: { a: { b: [1, null, "ü😀"] } } });
    expect(r.success).toBe(true);
    expect(r.success && r.data.attrs).toEqual({ a: { b: [1, null, "ü😀"] } });
  });
});

describe("EntryPatch", () => {
  it("accepts {}", () => {
    expect(EntryPatch.safeParse({}).success).toBe(true);
  });
});

describe("EntryPatch clearing", () => {
  it("accepts null on reserved fields to clear them", () => {
    const r = EntryPatch.safeParse({ due_at: null, remind_at: null, status: null, priority: null, scheduled_for: null });
    expect(r.success).toBe(true);
  });
  it("still rejects null kind/title", () => {
    expect(EntryPatch.safeParse({ title: null }).success).toBe(false);
  });
});

describe("EntryPatch scheduled_for", () => {
  it("accepts a valid day and rejects a malformed one", () => {
    expect(EntryPatch.safeParse({ scheduled_for: "2026-12-09" }).success).toBe(true);
    expect(EntryPatch.safeParse({ scheduled_for: "2026-1-5" }).success).toBe(false);
  });
});
