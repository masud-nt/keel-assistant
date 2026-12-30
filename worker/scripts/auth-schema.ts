// Prints the SQL that Better Auth needs for the options in src/accounts/auth.ts. Run it after changing them or upgrading,
// and put any difference in a new file in migrations/.
//   pnpm --filter worker auth:schema
import { DatabaseSync } from "node:sqlite";
import { getMigrations } from "better-auth/db/migration";
import { authOptions } from "../src/accounts/auth";
import type { Env } from "../src/env";

const env = { ACCOUNTS: new DatabaseSync(":memory:"), PUBLIC_URL: "http://localhost", BETTER_AUTH_SECRET: "only-used-to-print-the-schema-0000" } as unknown as Env;
const { compileMigrations } = await getMigrations(authOptions(env, { erase: async () => {}, later: () => {} }));
console.log(await compileMigrations());
