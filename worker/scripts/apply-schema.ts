// Applies db/schema.surql to a SurrealDB instance. Node-only (not bundled into the Worker).
// CLI: pnpm --filter worker db:apply
//   reads SURREAL_URL, SURREAL_NS, SURREAL_DB, SURREAL_USER, SURREAL_PASS, SURREAL_AUTH_LEVEL ("database" default | "root")
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Surreal } from "surrealdb";

export type DbConn = { url: string; ns: string; db: string; user: string; pass: string; authLevel?: "root" | "database" };

const here = dirname(fileURLToPath(import.meta.url));
export const SCHEMA_PATH = resolve(here, "../db/schema.surql");

/**
 * Applies the (idempotent) schema. Throws on any failed statement.
 * Root users also ensure the namespace + database exist; database users (SurrealDB Earth) apply into the existing one.
 */
export async function applySchema(conn: DbConn, schema = readFileSync(SCHEMA_PATH, "utf8")): Promise<void> {
  const db = new Surreal();
  if (conn.authLevel === "database") {
    await db.connect(conn.url, {
      namespace: conn.ns,
      database: conn.db,
      authentication: { namespace: conn.ns, database: conn.db, username: conn.user, password: conn.pass },
    });
    try {
      await db.query(schema).collect();
    } finally {
      await db.close();
    }
    return;
  }
  await db.connect(conn.url, { authentication: { username: conn.user, password: conn.pass } });
  try {
    await db.query(`DEFINE NAMESPACE IF NOT EXISTS ${ident(conn.ns)}`).collect();
    await db.use({ namespace: conn.ns });
    await db.query(`DEFINE DATABASE IF NOT EXISTS ${ident(conn.db)}`).collect();
    await db.use({ namespace: conn.ns, database: conn.db });
    await db.query(schema).collect();
  } finally {
    await db.close();
  }
}

function ident(name: string): string {
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error(`invalid identifier: ${name}`);
  return name;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const need = (k: string) => {
    const v = process.env[k];
    if (!v) throw new Error(`missing env ${k}`);
    return v;
  };
  applySchema({
    url: need("SURREAL_URL"),
    ns: need("SURREAL_NS"),
    db: need("SURREAL_DB"),
    user: need("SURREAL_USER"),
    pass: need("SURREAL_PASS"),
    authLevel: process.env.SURREAL_AUTH_LEVEL === "root" ? "root" : "database",
  }).then(
    () => console.log("schema applied"),
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
