// Applies the schema to a SurrealDB instance from this computer. The deployed Worker can also do it: POST /admin/migrate.
// Reads SURREAL_URL, SURREAL_NS, SURREAL_DB, SURREAL_USER, SURREAL_PASS and SURREAL_AUTH_LEVEL ("database" by default, or "root").
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createDb, type DbConfig } from "../src/db/client";
import { SCHEMA } from "../src/db/schema";

/** Safe to run again. Root users also get the namespace and database created. */
export async function applySchema(conn: DbConfig): Promise<void> {
  const db = createDb(conn);
  if (conn.authLevel === "root") {
    for (const name of [conn.ns, conn.db]) if (!/^\w+$/.test(name)) throw new Error(`invalid name: ${name}`);
    await db.query(`DEFINE NAMESPACE IF NOT EXISTS ${conn.ns}`);
    await db.query(`DEFINE DATABASE IF NOT EXISTS ${conn.db}`);
  }
  await db.query(SCHEMA);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const env = (k: string) => {
    const v = process.env[k];
    if (!v) throw new Error(`missing env ${k}`);
    return v;
  };
  await applySchema({
    url: env("SURREAL_URL"),
    ns: env("SURREAL_NS"),
    db: env("SURREAL_DB"),
    user: env("SURREAL_USER"),
    pass: env("SURREAL_PASS"),
    authLevel: process.env.SURREAL_AUTH_LEVEL === "root" ? "root" : "database",
  });
  console.log("schema applied");
}
