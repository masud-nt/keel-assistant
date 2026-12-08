import { createAI } from "agents/models/ai-sdk";
import type { LanguageModel } from "ai";
import type { Env } from "../env";

export const DEFAULT_MODEL = "@cf/zai-org/glm-4.7-flash";

export function getModel(env: Env, override?: string): LanguageModel {
  return createAI({ binding: env.AI })(override ?? env.ASSISTANT_MODEL ?? DEFAULT_MODEL) as LanguageModel;
}
