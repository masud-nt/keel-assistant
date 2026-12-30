import { defineConfig } from "vitest/config";

// The assistant engine and helpers: plain Node, no database and no network.
export default defineConfig({ test: { include: ["test/engine/**/*.test.ts"], environment: "node" } });
