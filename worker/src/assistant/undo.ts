import { CLEARABLE_FIELDS, type EntryPatch } from "@pa/shared";
import type { MemoryRepository } from "../repo/memory-repository";
import { entryEmbeddingText } from "../ai/embed";

export class ChangedSinceError extends Error {
  constructor() {
    super("changed_since");
    this.name = "ChangedSinceError";
  }
}

/**
 * Reverts everything one message changed.
 * - Refuses (ChangedSinceError, nothing reverted) if any entry it touched was revised afterwards by another message,
 *   or if an entry it created is now linked to by another message.
 * - Idempotent: if the message was already undone, returns { reverted: 0 }.
 * - All embeddings are computed before the first write, so an AI failure leaves nothing half-reverted.
 */
export async function undoMessage(
  repo: MemoryRepository,
  embed: (text: string) => Promise<number[]>,
  owner: string,
  messageId: string,
): Promise<{ reverted: number }> {
  const undoCause = `undo:${messageId}`;
  const ch = await repo.changesByMessage(owner, messageId);

  const firstBefore = new Map<string, Record<string, unknown> | null>();
  for (const r of ch.revisions) if (!firstBefore.has(r.entry_id)) firstBefore.set(r.entry_id, r.before);

  // Check phase: already undone? changed since? still referenced?
  for (const id of firstBefore.keys()) {
    const revs = await repo.revisionsOf(owner, id);
    if (revs.some((r) => r.cause_message === undoCause)) return { reverted: 0 };
    let lastMine = -1;
    revs.forEach((r, i) => {
      if (r.cause_message === messageId) lastMine = i;
    });
    if (revs.slice(lastMine + 1).some((r) => r.cause_message !== messageId)) throw new ChangedSinceError();
    if (firstBefore.get(id) === null) {
      const links = await repo.linksOf(owner, id);
      if (links.some((l) => l.cause_message !== messageId)) throw new ChangedSinceError();
    }
  }

  // Prepare phase: compute every restore patch and embedding before writing anything.
  const restores: Array<{ id: string; patch: EntryPatch; embedding: number[] }> = [];
  for (const [id, before] of firstBefore) {
    if (before === null) continue;
    const patch = snapshotToPatch(before);
    const embedding = await embed(
      entryEmbeddingText({ kind: String(before.kind), title: String(before.title), body: before.body as string, attrs: before.attrs as Record<string, unknown> }),
    );
    restores.push({ id, patch, embedding });
  }

  // Write phase.
  const cause = { causeMessage: undoCause };
  let reverted = 0;
  for (const linkId of ch.links) {
    await repo.unlink(owner, linkId);
    reverted++;
  }
  for (const r of restores.reverse()) {
    await repo.updateEntry(owner, r.id, r.patch, { ...cause, embedding: r.embedding });
    reverted++;
  }
  for (const [id, before] of [...firstBefore.entries()].reverse()) {
    if (before !== null) continue;
    await repo.softDelete(owner, id, cause);
    reverted++;
  }
  return { reverted };
}

function snapshotToPatch(b: Record<string, unknown>): EntryPatch {
  const patch: Record<string, unknown> = {
    kind: b.kind,
    title: b.title,
    body: b.body ?? "",
    attrs: b.attrs ?? {},
  };
  for (const f of CLEARABLE_FIELDS) {
    const v = b[f];
    patch[f] = v == null ? null : f === "due_at" || f === "remind_at" ? String(v) : v;
  }
  return patch as EntryPatch;
}
