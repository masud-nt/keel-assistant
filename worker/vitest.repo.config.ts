import { defineConfig } from "vitest/config";

// Repository/integration tests: run in Node against a local SurrealDB
// (docker run -p 8000:8000 surrealdb/surrealdb:v4 start --user root --pass root memory)
export default defineConfig({
  test: {
    include: ["test/repo/**/*.test.ts", "test/ai/**/*.test.ts", "test/assistant/**/*.test.ts"],
    environment: "node",
    testTimeout: 20000,
    hookTimeout: 20000,
  },
});
