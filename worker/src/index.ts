import { embedTexts } from "./ai/embed";
import { transcribeAudio } from "./ai/transcribe";
import { createDb } from "./db/client";
import { SCHEMA } from "./db/schema";
import { createStore } from "./db/store";
import { callWorkersAi } from "./engine/models";
import type { Env } from "./env";
import { createApp, type Deps } from "./http/app";
import { v1 } from "./http/v1";

const db = (env: Env) =>
  createDb({
    url: env.SURREAL_URL,
    ns: env.SURREAL_NS,
    db: env.SURREAL_DB,
    user: env.SURREAL_USER,
    pass: env.SURREAL_PASS,
    authLevel: env.SURREAL_AUTH_LEVEL === "root" ? "root" : "database",
  });

const deps: Deps = {
  store: (env) => createStore(db(env)),
  embed: (env, texts) => embedTexts(env.AI, texts),
  transcribe: (env, bytes) => transcribeAudio(env.AI, bytes),
  call: (env, params) => callWorkersAi(env.AI, { params }),
  migrate: async (env) => {
    await db(env).query(SCHEMA);
  },
};

export { Hasher } from "./accounts/hasher";
export default createApp(deps, v1(deps));
