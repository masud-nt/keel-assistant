import { createApp } from "./http/routes";
import { SurrealRepository } from "./repo/surreal-repository";
import { embedText } from "./ai/embed";
import type { Env } from "./env";

// Repository is created per request from env (secrets are not available at module top level).
const app = createApp({
  repo: (env: Env) =>
    new SurrealRepository({
      url: env.SURREAL_URL,
      ns: env.SURREAL_NS,
      db: env.SURREAL_DB,
      user: env.SURREAL_USER,
      pass: env.SURREAL_PASS,
      authLevel: env.SURREAL_AUTH_LEVEL === "root" ? "root" : "database",
    }),
  embed: (env: Env, text: string) => embedText(env.AI, text),
});

export default app;
