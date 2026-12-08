import type { Entry, EntryInput, EntryPatch, EntryStatus, KindDef, LinkInput, Message, Receipt, Settings, SyncCursor } from "@pa/shared";

export type LinkRow = { id: string; from: string; to: string; relation: string; cause_message?: string };
export type LinkChange = LinkRow & { updated_at: string; deleted_at?: string };

export type ListFilter = {
  kind?: string;
  status?: EntryStatus;
  scheduledFor?: string;
  dueBefore?: string;
  linkedTo?: string;
  limit?: number;
};

export type ChangesPage = {
  entries: Entry[];
  links: LinkChange[];
  /** Cursor to pass on the next call (equals the input cursor when nothing new). */
  next: SyncCursor | null;
  hasMore: boolean;
};

export class NotFoundError extends Error {
  constructor(what = "not_found") {
    super(what);
    this.name = "NotFoundError";
  }
}

/** The only door to storage. Every method is scoped to `owner`. */
export interface MemoryRepository {
  createEntry(owner: string, input: EntryInput, embedding?: number[], opts?: { causeMessage?: string }): Promise<Entry>;
  getEntry(owner: string, id: string): Promise<Entry | null>;
  updateEntry(
    owner: string,
    id: string,
    patch: EntryPatch,
    opts?: { causeMessage?: string; embedding?: number[] },
  ): Promise<Entry>;
  softDelete(owner: string, id: string, opts?: { causeMessage?: string }): Promise<void>;
  listEntries(owner: string, filter: ListFilter): Promise<Entry[]>;
  link(owner: string, input: LinkInput, opts?: { causeMessage?: string }): Promise<{ id: string }>;
  unlink(owner: string, linkId: string): Promise<void>;
  linksOf(owner: string, entryId: string): Promise<LinkRow[]>;
  changesSince(owner: string, cursor: SyncCursor | null, limit: number): Promise<ChangesPage>;
  searchSimilar(
    owner: string,
    vector: number[],
    k: number,
    filter?: { kind?: string },
  ): Promise<Array<{ entry: Entry; score: number }>>;
  addMessage(owner: string, m: { role: "user" | "assistant"; content: string; processed?: boolean; model?: string }): Promise<Message>;
  finishMessage(owner: string, id: string, patch: { processed?: boolean; partial?: boolean; receipt?: Receipt }): Promise<void>;
  /** Last n messages, oldest → newest. */
  recentMessages(owner: string, n: number): Promise<Message[]>;
  getSettings(owner: string): Promise<Settings>;
  putSettings(owner: string, patch: Partial<Settings>): Promise<Settings>;
  listKinds(owner: string): Promise<KindDef[]>;
  registerKind(owner: string, k: KindDef, opts?: { causeMessage?: string }): Promise<{ created: boolean }>;
  changesByMessage(owner: string, messageId: string): Promise<MessageChanges>;
  /** All revisions of one entry, oldest first. */
  revisionsOf(owner: string, entryId: string): Promise<Array<{ cause_message?: string; at: string }>>;
}

export type MessageChanges = {
  revisions: Array<{ entry_id: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; at: string }>;
  links: string[];
  kinds: string[];
};
