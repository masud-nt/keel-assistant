import { describe, it, expect } from "vitest";
import { freshDb, openDb } from "../helpers/surreal";
import { SurrealRepository } from "../../src/repo/surreal-repository";

describe("SurrealRepository database-level auth", () => {
  it("signs in as a database user (as on SurrealDB Earth) and can write", async () => {
    const conn = await freshDb();
    const db = await openDb(conn);
    await db.query("DEFINE USER pa_worker ON DATABASE PASSWORD 'test-only-pw' ROLES EDITOR").collect();
    await db.close();

    const repo = new SurrealRepository({ ...conn, user: "pa_worker", pass: "test-only-pw", authLevel: "database" });
    const e = await repo.createEntry("a", { kind: "note", title: "hello" });
    expect((await repo.getEntry("a", e.id))!.title).toBe("hello");
  });
});

describe("applySchema with a database user", () => {
  it("applies the schema without trying to create the namespace/database", async () => {
    const { applySchema } = await import("../../scripts/apply-schema");
    const conn = await freshDb();
    const db = await openDb(conn);
    await db.query("DEFINE USER pa_schema ON DATABASE PASSWORD 'test-only-pw' ROLES EDITOR").collect();
    await db.close();
    await expect(
      applySchema({ ...conn, user: "pa_schema", pass: "test-only-pw", authLevel: "database" }),
    ).resolves.toBeUndefined();
  });
});
