import type { Entry, EntryInput, EntryPatch, EntryStatus, LinkInput, SyncCursor } from "@pa/shared";

export type LinkRow = { id: string; from: string; to: string; relation: string };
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
  createEntry(owner: string, input: EntryInput, embedding?: number[]): Promise<Entry>;
  getEntry(owner: string, id: string): Promise<Entry | null>;
  updateEntry(
    owner: string,
    id: string,
    patch: EntryPatch,
    opts?: { causeMessage?: string; embedding?: number[] },
  ): Promise<Entry>;
  softDelete(owner: string, id: string, opts?: { causeMessage?: string }): Promise<void>;
  listEntries(owner: string, filter: ListFilter): Promise<Entry[]>;
  link(owner: string, input: LinkInput): Promise<{ id: string }>;
  unlink(owner: string, linkId: string): Promise<void>;
  linksOf(owner: string, entryId: string): Promise<LinkRow[]>;
  changesSince(owner: string, cursor: SyncCursor | null, limit: number): Promise<ChangesPage>;
  searchSimilar(
    owner: string,
    vector: number[],
    k: number,
    filter?: { kind?: string },
  ): Promise<Array<{ entry: Entry; score: number }>>;
}
