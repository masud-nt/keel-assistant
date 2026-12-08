import { Surreal } from "surrealdb";
import { applySchema, type DbConn } from "../../scripts/apply-schema";

export type { DbConn };

const LOCAL = { url: process.env.TEST_SURREAL_URL ?? "http://127.0.0.1:8000", user: "root", pass: "root" };

/** A brand-new database on the local test server with the schema applied. */
export async function freshDb(): Promise<DbConn> {
  const conn: DbConn = { ...LOCAL, ns: "test", db: `t_${Date.now()}_${Math.floor(Math.random() * 1e6)}` };
  await applySchema(conn);
  return conn;
}

/** Raw SDK handle for tests that probe the schema directly. */
export async function openDb(conn: DbConn): Promise<Surreal> {
  const db = new Surreal();
  await db.connect(conn.url, {
    namespace: conn.ns,
    database: conn.db,
    authentication: { username: conn.user, password: conn.pass },
  });
  return db;
}
