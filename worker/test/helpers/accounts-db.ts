import { applyD1Migrations, env, type D1Migration } from "cloudflare:test";

const { ACCOUNTS, MIGRATIONS } = env as unknown as { ACCOUNTS: D1Database; MIGRATIONS: D1Migration[] };
await applyD1Migrations(ACCOUNTS, MIGRATIONS);
