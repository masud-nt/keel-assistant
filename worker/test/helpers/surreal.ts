import { applySchema } from "../../scripts/apply-schema";
import { createDb, type DbConfig } from "../../src/db/client";

/** The local test server. Start it with `pnpm --filter worker db:local`. */
export const LOCAL = { url: process.env.TEST_SURREAL_URL ?? "http://127.0.0.1:8010", user: "root", pass: "root", authLevel: "root" as const };

/** A brand-new database on the local server, with nothing in it. */
export async function emptyDb(): Promise<DbConfig> {
  const conn: DbConfig = { ...LOCAL, ns: "test", db: `t_${Date.now()}_${Math.floor(Math.random() * 1e6)}` };
  const db = createDb(conn);
  await db.query("DEFINE NAMESPACE IF NOT EXISTS test");
  await db.query(`DEFINE DATABASE IF NOT EXISTS ${conn.db}`);
  return conn;
}

/** The same, with the schema applied. */
export async function freshDb(): Promise<DbConfig> {
  const conn = await emptyDb();
  await applySchema(conn);
  return conn;
}
