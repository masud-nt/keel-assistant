import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Surreal } from "surrealdb";
import { freshDb, openDb, type DbConn } from "../helpers/surreal";
import { applySchema } from "../../scripts/apply-schema";

let conn: DbConn;
let db: Surreal;

beforeAll(async () => {
  conn = await freshDb();
  db = await openDb(conn);
});
afterAll(async () => {
  await db?.close();
});

describe("schema.surql", () => {
  it("applies cleanly twice", async () => {
    await expect(applySchema(conn)).resolves.toBeUndefined();
    await expect(applySchema(conn)).resolves.toBeUndefined();
  });

  it('rejects entry with status "closed"', async () => {
    await expect(
      db.query("CREATE entry CONTENT { owner: 'a', kind: 'task', title: 't', status: 'closed' }").collect(),
    ).rejects.toThrow();
  });

  it("stores deeply nested attrs unchanged", async () => {
    const attrs = { nested: { arr: [1, null, "ü😀"], deep: { x: true, s: "naïve" } } };
    const [rows] = await db
      .query<[Array<{ attrs: unknown }>]>("CREATE entry CONTENT { owner: 'a', kind: 'note', title: 't', attrs: $attrs }", { attrs })
      .collect();
    expect(rows[0].attrs).toEqual(attrs);
  });

  it("updated_at changes on update, created_at does not", async () => {
    const [[created]] = await db
      .query<[Array<{ id: unknown; created_at: Date; updated_at: Date }>]>(
        "CREATE entry CONTENT { owner: 'a', kind: 'note', title: 'first' }",
      )
      .collect();
    await new Promise((r) => setTimeout(r, 20));
    const [[updated]] = await db
      .query<[Array<{ created_at: Date; updated_at: Date }>]>("UPDATE $id SET title = 'second'", { id: created.id })
      .collect();
    expect(String(updated.created_at)).toBe(String(created.created_at));
    expect(String(updated.updated_at)).not.toBe(String(created.updated_at));
  });
});
