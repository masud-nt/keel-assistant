import { describe, it, expect } from "vitest";
import type { Change } from "@pa/shared";
import { formatReceipt } from "../../src/assistant/receipt";

const created = (kind: string, project?: string): Change => ({ op: "created", kind, title: "x", project });

describe("formatReceipt", () => {
  it('2 tasks to B + 1 decision to C → "Saved: 2 tasks → B · 1 decision → C"', () => {
    expect(formatReceipt([created("task", "B"), created("task", "B"), created("decision", "C")], "UTC")).toBe(
      "Saved: 2 tasks → B · 1 decision → C",
    );
  });

  it('idea without project → "Saved: 1 idea"', () => {
    expect(formatReceipt([created("idea")], "UTC")).toBe("Saved: 1 idea");
  });

  it('reminder at 2026-12-10T04:00:00Z in Asia/Dhaka → contains "reminder Thu 10:00"', () => {
    const s = formatReceipt([{ op: "reminder_set", entry_id: "e1", details: { remind_at: "2026-12-10T04:00:00Z" } }], "Asia/Dhaka");
    expect(s).toContain("reminder Thu 10:00");
  });

  it('no changes → ""', () => {
    expect(formatReceipt([], "UTC")).toBe("");
  });

  it('completed 2 → contains "done 2"', () => {
    const s = formatReceipt([{ op: "completed", entry_id: "a" }, { op: "completed", entry_id: "b" }], "UTC");
    expect(s).toContain("done 2");
  });

  it("links alone do not produce noise", () => {
    expect(formatReceipt([{ op: "linked", link_id: "l1" }], "UTC")).toBe("");
  });
});
