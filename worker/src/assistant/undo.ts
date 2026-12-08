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
 * Reverts everything one message changed. Refuses (ChangedSinceError, nothing reverted) if any entry it touched
 * was revised afterwards by another message. Entries it created are soft-deleted; entries it modified get their
 * pre-message snapshot back; links it created are removed.
 */
export async function undoMessage(
  repo: MemoryRepository,
  embed: (text: string) => Promise<number[]>,
  owner: string,
  messageId: string,
): Promise<{ reverted: number }> {
  const ch = await repo.changesByMessage(owner, messageId);
  const cause = { causeMessage: `undo:${messageId}` };

  const firstBefore = new Map<string, Record<string, unknown> | null>();
  for (const r of ch.revisions) if (!firstBefore.has(r.entry_id)) firstBefore.set(r.entry_id, r.before);

  for (const id of firstBefore.keys()) {
    const revs = await repo.revisionsOf(owner, id);
    let lastMine = -1;
    revs.forEach((r, i) => {
      if (r.cause_message === messageId) lastMine = i;
    });
    if (revs.slice(lastMine + 1).some((r) => r.cause_message !== messageId)) throw new ChangedSinceError();
  }

  let reverted = 0;
  for (const linkId of ch.links) {
    await repo.unlink(owner, linkId);
    reverted++;
  }
  for (const [id, before] of [...firstBefore.entries()].reverse()) {
    if (before === null) {
      await repo.softDelete(owner, id, cause);
    } else {
      const patch = snapshotToPatch(before);
      const embedding = await embed(entryEmbeddingText({ kind: String(before.kind), title: String(before.title), body: before.body as string, attrs: before.attrs as Record<string, unknown> }));
      await repo.updateEntry(owner, id, patch, { ...cause, embedding });
    }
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
