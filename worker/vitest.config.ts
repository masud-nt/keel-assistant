import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

// Route tests run inside the Workers runtime (workerd via Miniflare).
export default defineConfig({
  plugins: [
    cloudflareTest({
      main: "./src/index.ts",
      miniflare: { compatibilityDate: "2026-12-01", compatibilityFlags: ["nodejs_compat"], r2Buckets: ["MEDIA"] },
    }),
  ],
  test: { include: ["test/http/**/*.test.ts"] },
});
