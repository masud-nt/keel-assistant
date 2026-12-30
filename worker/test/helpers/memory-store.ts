import { applySet, type Entry, type Link, type Message, type Op, type Settings } from "@pa/shared";
import type { Store } from "../../src/db/store";

/** A store that keeps everything in memory, for tests of the HTTP layer. */
export function memoryStore() {
  const entries = new Map<string, Entry & { owner: string; embedding?: number[] }>();
  const links = new Map<string, Link & { owner: string }>();
  const messages = new Map<string, Message & { owner: string }>();
  const settings = new Map<string, Settings>();
  const mine = <T extends { owner: string }>(m: Map<string, T>, owner: string) => [...m.values()].filter((x) => x.owner === owner).map(({ owner: _, ...x }) => x);
  const save = (owner: string, op: Op) => {
    if (op.t === "entry") entries.set(op.id, { ...applySet(entries.get(op.id), op.id, op.set, op.at), owner });
    if (op.t === "link") links.set(op.id, { id: op.id, from: op.from, to: op.to, relation: op.relation, owner, ...(op.deleted ? { deleted_at: op.at } : {}) });
    if (op.t === "message") messages.set(op.id, { id: op.id, role: op.role, content: op.content, receipt: op.receipt, created_at: op.at, owner });
    if (op.t === "settings") settings.set(owner, { tz: "UTC", ...settings.get(owner), ...op.set });
  };
  const store: Store = {
    async sync(owner, ops) {
      ops.forEach((op) => save(owner, op));
      return {
        rejected: [],
        entries: mine(entries, owner) as unknown as Entry[],
        links: mine(links, owner) as unknown as Link[],
        messages: mine(messages, owner) as unknown as Message[],
        settings: settings.get(owner) ?? { tz: "UTC" },
        cursor: "c1",
        more: false,
      };
    },
    async unembedded(owner, limit) {
      return [...entries.values()].filter((e) => e.owner === owner && !e.embedding && !e.deleted_at).slice(0, limit);
    },
    async setEmbeddings(_owner, items) {
      for (const { id, embedding } of items) entries.set(id, { ...entries.get(id)!, embedding });
    },
    async nearest(owner, _vector, k) {
      return [...entries.values()].filter((e) => e.owner === owner && e.embedding).slice(0, k).map((e) => ({ id: e.id, kind: e.kind, title: e.title, body: e.body, score: 0.9 }));
    },
    async resetEmbeddings(owner) {
      for (const e of entries.values()) if (e.owner === owner) delete e.embedding;
    },
    async erase(owner) {
      for (const m of [entries, links, messages]) for (const [id, x] of m) if (x.owner === owner) m.delete(id);
      settings.delete(owner);
    },
  };
  return { store, entries, links, messages, settings, save };
}
