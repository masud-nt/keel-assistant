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
  /** Image entries already created from the user's attachments. */
  attachments?: Array<{ id: string; title: string }>;
  /** Changes made before the loop (e.g. image entries); prepended to the receipt. */
  preChanges?: Change[];
};

export type RunResult = { reply: string; receipt: Receipt; partial: boolean; steps: number };

export async function runAssistant(a: RunArgs): Promise<RunResult> {
  const changes: Change[] = [...(a.preChanges ?? [])];
  const [kinds, projects] = await Promise.all([
    a.repo.listKinds(a.owner),
    a.repo.listEntries(a.owner, { kind: "project", limit: 30 }),
  ]);
  const baseSystem = buildSystemPrompt({
    now: localNow(a.tz, a.now),
    tz: a.tz,
    kinds,
    projects: projects.map((p) => ({ id: p.id, title: p.title })),
  });
  const att = a.attachments ?? [];
  const system = att.length
    ? `${baseSystem}

The user attached ${att.length} image(s) with ids ${att.map((x) => x.id).join(", ")}. If they belong to a project, task or idea, link each one with link_items using relation attached_to (from the image id to that item); otherwise leave them standalone. Do not create image entries yourself.`
    : baseSystem;
  const messages: ModelMessage[] = [
    ...a.history.map((m) => ({ role: m.role, content: m.content }) as ModelMessage),
    { role: "user", content: a.userText },
  ];
  const tools = buildTools({ repo: a.repo, embed: a.embed, owner: a.owner, messageId: a.messageId, tz: a.tz, changes });
  const receipt = (): Receipt => ({ changes, summary: formatReceipt(changes, a.tz) });

  try {
    const res = await generateText({ model: a.model, system, messages, tools, stopWhen: isStepCount(MAX_STEPS) });
    await linkOrphanAttachments(a, changes);
    const reply = res.text.trim() || (changes.length ? "Done." : "");
    return { reply, receipt: receipt(), partial: false, steps: res.steps.length };
  } catch (e) {
    if (changes.length > (a.preChanges?.length ?? 0)) return { reply: PARTIAL_REPLY, receipt: receipt(), partial: true, steps: -1 };
    throw new ModelUnavailableError(e);
  }
}

/**
 * Weak models often forget to link attached photos. Any attachment the model did not link is attached to the first
 * non-image item this message created; with nothing created it stays standalone.
 */
async function linkOrphanAttachments(a: RunArgs, changes: Change[]): Promise<void> {
  const att = a.attachments ?? [];
  if (!att.length) return;
  const target = changes.find((c) => c.op === "created" && c.kind !== "image" && c.kind !== "project" && c.entry_id)?.entry_id;
  if (!target) return;
  for (const img of att) {
    const links = await a.repo.linksOf(a.owner, img.id);
    if (links.some((l) => l.relation === "attached_to")) continue;
    const l = await a.repo.link(a.owner, { from: img.id, to: target, relation: "attached_to" }, { causeMessage: a.messageId });
    changes.push({ op: "linked", link_id: l.id, entry_id: img.id, details: { to: target, relation: "attached_to" } });
  }
}
