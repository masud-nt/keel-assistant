import type { Entry, Link, Op, Settings } from "@pa/shared";
import type { Draft, LocalMessage, Prefs, Snapshot, Storage } from "./storage";

/** The little of SQLite this needs. `prepare` returns a function that runs the statement and gives the last row's number. */
export type Sql = {
  exec(sql: string): void;
  all<T>(sql: string): T[];
  prepare(sql: string): (...params: Array<string | number>) => number;
  transaction(fn: () => void): void;
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS entries (id TEXT PRIMARY KEY, json TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS links (id TEXT PRIMARY KEY, json TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, waiting INTEGER NOT NULL, json TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS outbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, json TEXT NOT NULL) WITHOUT ROWID;
`;

/** The phone's copy of everything, in one SQLite file. */
export function sqliteStorage(sql: Sql): Storage {
  sql.exec(SCHEMA);
  const put = {
    entry: sql.prepare("INSERT OR REPLACE INTO entries (id, json) VALUES (?, ?)"),
    link: sql.prepare("INSERT OR REPLACE INTO links (id, json) VALUES (?, ?)"),
    message: sql.prepare("INSERT OR REPLACE INTO messages (id, waiting, json) VALUES (?, ?, ?)"),
    meta: sql.prepare("INSERT OR REPLACE INTO meta (key, json) VALUES (?, ?)"),
    op: sql.prepare("INSERT INTO outbox (json) VALUES (?)"),
  };
  const dropMessage = sql.prepare("DELETE FROM messages WHERE id = ?");
  const dropOp = sql.prepare("DELETE FROM outbox WHERE seq = ?");

  const read = <T>(rows: Array<{ json: string }>): T[] =>
    rows.flatMap((r) => {
      try {
        return [JSON.parse(r.json) as T];
      } catch {
        console.warn("unreadable row skipped");
        return [];
      }
    });

  return {
    load(): Snapshot {
      const meta = new Map(sql.all<{ key: string; json: string }>("SELECT key, json FROM meta").map((r) => [r.key, r]));
      const one = <T>(key: string): T | undefined => (meta.has(key) ? read<T>([meta.get(key)!])[0] : undefined);
      const cursor = one<string | null>("cursor");
      const settings = one<Settings>("settings");
      const prefs = one<Prefs>("prefs");
      const draft = one<Draft>("draft");
      return {
        entries: read<Entry>(sql.all("SELECT json FROM entries")),
        links: read<Link>(sql.all("SELECT json FROM links")),
        messages: read<LocalMessage>(sql.all("SELECT json FROM messages")),
        outbox: sql.all<{ seq: number; json: string }>("SELECT seq, json FROM outbox ORDER BY seq").flatMap((r) => read<Op>([r]).map((op) => ({ seq: r.seq, op }))),
        ...(settings ? { settings } : {}),
        ...(prefs ? { prefs } : {}),
        ...(draft ? { draft } : {}),
        ...(cursor !== undefined ? { cursor } : {}),
      };
    },
    write(b) {
      const seqs: number[] = [];
      sql.transaction(() => {
        if (b.reset) sql.exec("DELETE FROM entries; DELETE FROM links; DELETE FROM messages WHERE waiting = 0;");
        b.entries?.forEach((e) => put.entry(e.id, JSON.stringify(e)));
        b.links?.forEach((l) => put.link(l.id, JSON.stringify(l)));
        b.messages?.forEach((m) => put.message(m.id, m.state ? 1 : 0, JSON.stringify(m)));
        b.dropMessages?.forEach((id) => dropMessage(id));
        if (b.settings) put.meta("settings", JSON.stringify(b.settings));
        if (b.prefs) put.meta("prefs", JSON.stringify(b.prefs));
        if (b.draft) put.meta("draft", JSON.stringify(b.draft));
        if (b.cursor !== undefined) put.meta("cursor", JSON.stringify(b.cursor));
        b.push?.forEach((op) => seqs.push(put.op(JSON.stringify(op))));
        b.sent?.forEach((n) => dropOp(n));
      });
      return seqs;
    },
  };
}
