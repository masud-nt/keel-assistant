import { describe, it, expect, beforeEach } from "vitest";
import { freshDb } from "../helpers/surreal";
import { SurrealRepository } from "../../src/repo/surreal-repository";
import { undoMessage, ChangedSinceError } from "../../src/assistant/undo";

const embed = async () => new Array(768).fill(0).map((_, i) => (i === 0 ? 1 : 0));
let repo: SurrealRepository;
beforeEach(async () => {
  repo = new SurrealRepository(await freshDb());
});

describe("undoMessage", () => {
  it("message that created 2 entries + 1 link → both soft-deleted, link removed", async () => {
    const p = await repo.createEntry("a", { kind: "project", title: "B" }, undefined, { causeMessage: "m1" });
    const t = await repo.createEntry("a", { kind: "task", title: "t" }, undefined, { causeMessage: "m1" });
    await repo.link("a", { from: t.id, to: p.id, relation: "part_of" }, { causeMessage: "m1" });
    const r = await undoMessage(repo, embed, "a", "m1");
    expect(r.reverted).toBe(3);
    expect(await repo.listEntries("a", {})).toHaveLength(0);
    expect(await repo.linksOf("a", p.id)).toEqual([]);
  });

  it("message that updated title restores old title (and clears fields it added)", async () => {
    const e = await repo.createEntry("a", { kind: "task", title: "old" }, undefined, { causeMessage: "m0" });
    await repo.updateEntry("a", e.id, { title: "new", due_at: "2026-12-20T10:00:00Z" }, { causeMessage: "m1" });
    await undoMessage(repo, embed, "a", "m1");
    const got = await repo.getEntry("a", e.id);
    expect(got!.title).toBe("old");
    expect(got!.due_at).toBeUndefined();
    expect(got!.deleted_at).toBeUndefined();
  });

  it("a later message changed the same entry → ChangedSinceError and nothing reverted", async () => {
    const e = await repo.createEntry("a", { kind: "task", title: "v1" }, undefined, { causeMessage: "m1" });
    await repo.updateEntry("a", e.id, { title: "v2" }, { causeMessage: "m2" });
    await expect(undoMessage(repo, embed, "a", "m1")).rejects.toBeInstanceOf(ChangedSinceError);
    expect((await repo.getEntry("a", e.id))!.title).toBe("v2");
  });

  it("unknown message → reverted 0", async () => {
    expect(await undoMessage(repo, embed, "a", "nope")).toEqual({ reverted: 0 });
  });
});
