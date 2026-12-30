import { applySchema } from "../../scripts/apply-schema";
import type { DbConfig } from "../../src/db/client";

/** The local test server. Start it with `pnpm --filter worker db:local`. */
export const LOCAL = { url: process.env.TEST_SURREAL_URL ?? "http://127.0.0.1:8010", user: "root", pass: "root", authLevel: "root" as const };

/** A brand-new database on the local server, with the schema applied. */
export async function freshDb(): Promise<DbConfig> {
  const conn: DbConfig = { ...LOCAL, ns: "test", db: `t_${Date.now()}_${Math.floor(Math.random() * 1e6)}` };
  await applySchema(conn);
  return conn;
}
