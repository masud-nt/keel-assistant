import type { Entry, EntryInput, EntryPatch, KindDef, LinkInput, Message, Receipt, Settings, SyncCursor } from "@pa/shared";
import { NotFoundError, type ChangesPage, type ListFilter, type MemoryRepository } from "../../src/repo/memory-repository";

/** In-memory MemoryRepository for route tests (no database). */
export class FakeRepo implements MemoryRepository {
  entries = new Map<string, Entry & { embedding?: number[] }>();
  n = 0;
  async createEntry(owner: string, input: EntryInput, embedding?: number[]): Promise<Entry> {
    const now = new Date().toISOString();
    const e = { body: "", attrs: {}, ...input, id: `e${++this.n}`, owner, created_at: now, updated_at: now, embedding };
    this.entries.set(e.id, e);
    const { embedding: _omit, ...pub } = e;
    return pub;
  }
  async getEntry(owner: string, id: string) {
    const e = this.entries.get(id);
    return e && e.owner === owner ? e : null;
  }
  async updateEntry(owner: string, id: string, patch: EntryPatch, opts: { embedding?: number[] } = {}) {
    const e = await this.getEntry(owner, id);
    if (!e) throw new NotFoundError();
    Object.assign(e, patch, opts.embedding ? { embedding: opts.embedding } : {});
    return e;
  }
  async softDelete(owner: string, id: string) {
    const e = await this.getEntry(owner, id);
    if (!e) throw new NotFoundError();
    e.deleted_at = new Date().toISOString();
  }
  async listEntries(_o: string, _f: ListFilter) {
    return [];
  }
  async link(_o: string, _i: LinkInput) {
    return { id: "l1" };
  }
  async unlink() {}
  async linksOf() {
    return [];
  }
  async changesSince(_o: string, cursor: SyncCursor | null, _limit: number): Promise<ChangesPage> {
    return { entries: [], links: [], next: cursor, hasMore: false };
  }
  async searchSimilar() {
    return [];
  }
  messages: Message[] = [];
  settings = new Map<string, Settings>();
  async addMessage(owner: string, m: { role: "user" | "assistant"; content: string; processed?: boolean; model?: string }) {
    const msg: Message = { id: `m${++this.n}`, owner, role: m.role, content: m.content, processed: m.processed ?? true, created_at: new Date().toISOString() };
    if (m.model) msg.model = m.model;
    this.messages.push(msg);
    return msg;
  }
  async finishMessage(owner: string, id: string, patch: { processed?: boolean; partial?: boolean; receipt?: Receipt }) {
    const m = this.messages.find((x) => x.id === id && x.owner === owner);
    if (m) Object.assign(m, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
  }
  async recentMessages(owner: string, n: number) {
    return this.messages.filter((m) => m.owner === owner).slice(-n);
  }
  async getSettings(owner: string): Promise<Settings> {
    return this.settings.get(owner) ?? { tz: "UTC" };
  }
  async putSettings(owner: string, patch: Partial<Settings>) {
    const s = { ...(await this.getSettings(owner)), ...patch } as Settings;
    this.settings.set(owner, s);
    return s;
  }
  async listKinds(): Promise<KindDef[]> {
    return [];
  }
  async registerKind() {
    return { created: true };
  }
  async changesByMessage() {
    return { revisions: [], links: [], kinds: [] };
  }
  async revisionsOf() {
    return [];
  }
}
