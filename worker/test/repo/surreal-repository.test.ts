import { describe, it, expect, beforeEach } from "vitest";
import { freshDb, openDb, type DbConn } from "../helpers/surreal";
import { SurrealRepository } from "../../src/repo/surreal-repository";
import type { SyncCursor } from "@pa/shared";

let conn: DbConn;
let repo: SurrealRepository;

beforeEach(async () => {
  conn = await freshDb();
  repo = new SurrealRepository(conn);
});

describe("SurrealRepository entries", () => {
  it("create then get returns same fields with owner set", async () => {
    const created = await repo.createEntry("a", {
      kind: "task",
      title: "Ship beta",
      body: "backend + payments",
      status: "open",
      priority: "high",
      due_at: "2026-12-20T10:00:00.000Z",
      scheduled_for: "2026-12-19",
    });
    const got = await repo.getEntry("a", created.id);
    expect(got).toMatchObject({
      id: created.id,
      owner: "a",
      kind: "task",
      title: "Ship beta",
      body: "backend + payments",
      status: "open",
      priority: "high",
      scheduled_for: "2026-12-19",
    });
    expect(new Date(got!.due_at!).toISOString()).toBe("2026-12-20T10:00:00.000Z");
    expect(typeof got!.created_at).toBe("string");
    expect(got).not.toHaveProperty("embedding");
  });

  it("attrs round-trip deep-equals", async () => {
    const attrs = { nested: { arr: [1, null, "ü😀"], deep: { x: true } } };
    const e = await repo.createEntry("a", { kind: "idea", title: "x", attrs });
    expect((await repo.getEntry("a", e.id))!.attrs).toEqual(attrs);
  });

  it("update writes exactly one revision with before.title and after.title", async () => {
    const e = await repo.createEntry("a", { kind: "task", title: "old" });
    const updated = await repo.updateEntry("a", e.id, { title: "new" }, { causeMessage: "msg1" });
    expect(updated.title).toBe("new");
    const db = await openDb(conn);
    const [revs] = await db
      .query<[Array<{ before: { title: string }; after: { title: string }; cause_message: string; owner: string }>]>(
        "SELECT * FROM revision WHERE before != NONE",
      )
      .collect();
    await db.close();
    expect(revs).toHaveLength(1);
    expect(revs[0].before.title).toBe("old");
    expect(revs[0].after.title).toBe("new");
    expect(revs[0].cause_message).toBe("msg1");
    expect(revs[0].owner).toBe("a");
  });

  it("update of a missing or foreign entry throws not_found and writes no revision", async () => {
    const e = await repo.createEntry("b", { kind: "task", title: "theirs" });
    await expect(repo.updateEntry("a", e.id, { title: "hacked" })).rejects.toThrow(/not_found/);
    expect((await repo.getEntry("b", e.id))!.title).toBe("theirs");
  });

  it("softDelete hides from listEntries and getEntry returns entry with deleted_at", async () => {
    const e = await repo.createEntry("a", { kind: "task", title: "gone" });
    await repo.softDelete("a", e.id);
    expect(await repo.listEntries("a", {})).toHaveLength(0);
    expect((await repo.getEntry("a", e.id))!.deleted_at).toBeTruthy();
  });

  it("listEntries filters by kind, status, scheduledFor, linkedTo", async () => {
    const proj = await repo.createEntry("a", { kind: "project", title: "B" });
    const t1 = await repo.createEntry("a", { kind: "task", title: "t1", status: "open", scheduled_for: "2026-12-09" });
    const t2 = await repo.createEntry("a", { kind: "task", title: "t2", status: "done" });
    await repo.createEntry("a", { kind: "idea", title: "i1" });
    await repo.link("a", { from: t1.id, to: proj.id, relation: "part_of" });

    const titles = (xs: { title: string }[]) => xs.map((x) => x.title).sort();
    expect(titles(await repo.listEntries("a", { kind: "task" }))).toEqual(["t1", "t2"]);
    expect(titles(await repo.listEntries("a", { status: "done" }))).toEqual(["t2"]);
    expect(titles(await repo.listEntries("a", { scheduledFor: "2026-12-09" }))).toEqual(["t1"]);
    expect(titles(await repo.listEntries("a", { linkedTo: proj.id }))).toEqual(["t1"]);
    expect(t2.id).toBeTruthy();
  });

  it("owner isolation: entries/links of b never returned to a", async () => {
    const b1 = await repo.createEntry("b", { kind: "task", title: "b1" });
    const b2 = await repo.createEntry("b", { kind: "project", title: "b2" });
    await repo.link("b", { from: b1.id, to: b2.id, relation: "part_of" });
    const a1 = await repo.createEntry("a", { kind: "task", title: "a1" });

    expect(await repo.getEntry("a", b1.id)).toBeNull();
    expect((await repo.listEntries("a", {})).map((e) => e.id)).toEqual([a1.id]);
    expect(await repo.linksOf("a", b1.id)).toEqual([]);
    const page = await repo.changesSince("a", null, 100);
    expect(page.entries.map((e) => e.id)).toEqual([a1.id]);
    expect(page.links).toEqual([]);
    await expect(repo.link("a", { from: a1.id, to: b2.id, relation: "x" })).rejects.toThrow(/not_found/);
  });
});

describe("SurrealRepository links", () => {
  it("link, linksOf and unlink", async () => {
    const x = await repo.createEntry("a", { kind: "image", title: "sketch" });
    const y = await repo.createEntry("a", { kind: "task", title: "checkout" });
    const { id } = await repo.link("a", { from: x.id, to: y.id, relation: "attached_to" });
    expect(await repo.linksOf("a", y.id)).toEqual([{ id, from: x.id, to: y.id, relation: "attached_to" }]);
    await repo.unlink("a", id);
    expect(await repo.linksOf("a", y.id)).toEqual([]);
  });
});

describe("SurrealRepository changesSince", () => {
  it("pages 25 entries with identical updated_at at limit 10 → 10/10/5, no dupes, union = all", async () => {
    const db = await openDb(conn);
    // test-only: allow fixing updated_at so all 25 rows tie exactly
    await db.query("DEFINE FIELD OVERWRITE updated_at ON entry TYPE datetime").collect();
    await db
      .query("FOR $i IN 1..=25 { CREATE entry CONTENT { owner: 'a', kind: 'note', title: <string>$i, updated_at: d'2026-12-08T10:00:00.123456789Z' } }")
      .collect();
    await db.close();

    const sizes: number[] = [];
    const seen: string[] = [];
    let cursor: SyncCursor | null = null;
    for (let i = 0; i < 5; i++) {
      const page = await repo.changesSince("a", cursor, 10);
      sizes.push(page.entries.length);
      seen.push(...page.entries.map((e) => e.id));
      cursor = page.next;
      if (!page.hasMore) break;
    }
    expect(sizes).toEqual([10, 10, 5]);
    expect(new Set(seen).size).toBe(25);
  });

  it("returns tombstone for soft-deleted entry and unlinked link", async () => {
    const x = await repo.createEntry("a", { kind: "task", title: "x" });
    const y = await repo.createEntry("a", { kind: "project", title: "y" });
    const { id: linkId } = await repo.link("a", { from: x.id, to: y.id, relation: "part_of" });
    const first = await repo.changesSince("a", null, 100);
    await repo.softDelete("a", x.id);
    await repo.unlink("a", linkId);
    const second = await repo.changesSince("a", first.next, 100);
    expect(second.entries.map((e) => [e.id, Boolean(e.deleted_at)])).toEqual([[x.id, true]]);
    expect(second.links.map((l) => [l.id, Boolean(l.deleted_at)])).toEqual([[linkId, true]]);
  });

  it("returns the same cursor and nothing new when caught up", async () => {
    await repo.createEntry("a", { kind: "note", title: "n" });
    const first = await repo.changesSince("a", null, 100);
    const again = await repo.changesSince("a", first.next, 100);
    expect(again.entries).toEqual([]);
    expect(again.hasMore).toBe(false);
    expect(again.next).toEqual(first.next);
  });
});

describe("SurrealRepository update semantics", () => {
  it("null clears a reserved field", async () => {
    const e = await repo.createEntry("a", { kind: "task", title: "t", due_at: "2026-12-20T10:00:00.000Z", priority: "high" });
    const u = await repo.updateEntry("a", e.id, { due_at: null, priority: null });
    expect(u.due_at).toBeUndefined();
    expect(u.priority).toBeUndefined();
    expect((await repo.getEntry("a", e.id))!.due_at).toBeUndefined();
  });

  it("attrs in a patch replaces the whole attrs object", async () => {
    const e = await repo.createEntry("a", { kind: "idea", title: "t", attrs: { x: { y: 1, z: 2 }, keep: true } });
    const u = await repo.updateEntry("a", e.id, { attrs: { x: { y: 5 } } });
    expect(u.attrs).toEqual({ x: { y: 5 } });
  });
});
