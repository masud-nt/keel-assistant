import { defineConfig } from "vitest/config";

// Data layer tests: plain Node against a local SurrealDB (`pnpm --filter worker db:local` starts one on port 8010).
export default defineConfig({ test: { include: ["test/db/**/*.test.ts"], environment: "node", testTimeout: 20_000, hookTimeout: 20_000 } });
