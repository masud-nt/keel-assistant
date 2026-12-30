import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";

// Route tests run inside the Workers runtime (workerd via Miniflare).
export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      main: "./src/index.ts",
      miniflare: {
        compatibilityDate: "2026-12-01",
        compatibilityFlags: ["nodejs_compat"],
        r2Buckets: ["MEDIA"],
        d1Databases: ["ACCOUNTS"],
        durableObjects: { HASHER: { className: "Hasher", useSQLite: true } },
        bindings: { MIGRATIONS: await readD1Migrations("./migrations") },
      },
    })),
  ],
  test: { include: ["test/http/**/*.test.ts"], setupFiles: ["./test/helpers/accounts-db.ts"] },
});
