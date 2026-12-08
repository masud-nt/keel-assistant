import { generateText, isStepCount, type LanguageModel, type ModelMessage } from "ai";
import type { Change, Message, Receipt } from "@pa/shared";
import type { MemoryRepository } from "../repo/memory-repository";
import { buildTools } from "./tools";
import { buildSystemPrompt, localNow } from "./prompt";
import { formatReceipt } from "./receipt";

export const MAX_STEPS = 5;
export const PARTIAL_REPLY = "I saved part of that — please check the receipt.";

export class ModelUnavailableError extends Error {
  constructor(cause?: unknown) {
    super(`model unavailable: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = "ModelUnavailableError";
  }
}

export type RunArgs = {
  model: LanguageModel;
  repo: MemoryRepository;
  embed: (text: string) => Promise<number[]>;
  owner: string;
  messageId: string;
  history: Message[];
  userText: string;
  tz: string;
  now: Date;
};

export type RunResult = { reply: string; receipt: Receipt; partial: boolean; steps: number };

export async function runAssistant(a: RunArgs): Promise<RunResult> {
  const changes: Change[] = [];
  const [kinds, projects] = await Promise.all([
    a.repo.listKinds(a.owner),
    a.repo.listEntries(a.owner, { kind: "project", limit: 30 }),
  ]);
  const system = buildSystemPrompt({
    now: localNow(a.tz, a.now),
    tz: a.tz,
    kinds,
    projects: projects.map((p) => ({ id: p.id, title: p.title })),
  });
  const messages: ModelMessage[] = [
    ...a.history.map((m) => ({ role: m.role, content: m.content }) as ModelMessage),
    { role: "user", content: a.userText },
  ];
  const tools = buildTools({ repo: a.repo, embed: a.embed, owner: a.owner, messageId: a.messageId, tz: a.tz, changes });
  const receipt = (): Receipt => ({ changes, summary: formatReceipt(changes, a.tz) });

  try {
    const res = await generateText({ model: a.model, system, messages, tools, stopWhen: isStepCount(MAX_STEPS) });
    const reply = res.text.trim() || (changes.length ? "Done." : "");
    return { reply, receipt: receipt(), partial: false, steps: res.steps.length };
  } catch (e) {
    if (changes.length > 0) return { reply: PARTIAL_REPLY, receipt: receipt(), partial: true, steps: -1 };
    throw new ModelUnavailableError(e);
  }
}
