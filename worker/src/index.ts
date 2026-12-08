import { createApp } from "./http/routes";
import { SurrealRepository } from "./repo/surreal-repository";
import { embedText } from "./ai/embed";
import type { Env } from "./env";
import { runAssistant } from "./assistant/run";
import { getModel } from "./assistant/model";
import { transcribeAudio } from "./ai/transcribe";

// Repository is created per request from env (secrets are not available at module top level).
const makeRepo = (env: Env) =>
    new SurrealRepository({
      url: env.SURREAL_URL,
      ns: env.SURREAL_NS,
      db: env.SURREAL_DB,
      user: env.SURREAL_USER,
      pass: env.SURREAL_PASS,
      authLevel: env.SURREAL_AUTH_LEVEL === "root" ? "root" : "database",
    });

const app = createApp({
  repo: makeRepo,
  embed: (env: Env, text: string) => embedText(env.AI, text),
  transcribe: (env: Env, bytes: ArrayBuffer) => transcribeAudio(env.AI, bytes),
  assistant: (env: Env, a) =>
    runAssistant({
      model: getModel(env, a.modelOverride),
      repo: makeRepo(env),
      embed: (t) => embedText(env.AI, t),
      owner: a.owner,
      messageId: a.messageId,
      history: a.history,
      userText: a.userText,
      tz: a.tz,
      now: a.now,
      attachments: a.attachments,
      preChanges: a.preChanges,
    }),
});

export default app;
