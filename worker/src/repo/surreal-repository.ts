import { Surreal, BoundQuery, RecordId } from "surrealdb";
import {
  CLEARABLE_FIELDS,
  type Entry,
  type EntryInput,
  type EntryPatch,
  type KindDef,
  type LinkInput,
  type Message,
  type Receipt,
  type Settings,
  type SyncCursor,
} from "@pa/shared";
import {
  NotFoundError,
  type ChangesPage,
  type LinkChange,
  type LinkRow,
  type ListFilter,
  type MemoryRepository,
  type MessageChanges,
} from "./memory-repository";

export type SurrealConn = {
  url: string;
  ns: string;
  db: string;
  user: string;
  pass: string;
  /** "database" signs in as a database-level user (production on Earth); "root" for local tests. Default "root". */
  authLevel?: "root" | "database";
};

const DATE_FIELDS = ["due_at", "remind_at"] as const;
// Projection used for every entry read: no embedding, full-precision timestamps as strings.
const ENTRY_FIELDS = "*, <string>id AS sid, <string>created_at AS cts, <string>updated_at AS uts";
const ENTRY_PROJ = `${ENTRY_FIELDS} OMIT embedding`;

type Row = Record<string, any>;

export class SurrealRepository implements MemoryRepository {
  private dbp: Promise<Surreal> | null = null;

  constructor(private readonly conn: SurrealConn) {}

  private db(): Promise<Surreal> {
    if (!this.dbp) {
      const db = new Surreal();
      this.dbp = db
        .connect(this.conn.url, {
          namespace: this.conn.ns,
          database: this.conn.db,
          authentication:
            this.conn.authLevel === "database"
              ? { namespace: this.conn.ns, database: this.conn.db, username: this.conn.user, password: this.conn.pass }
              : { username: this.conn.user, password: this.conn.pass },
        })
        .then(() => db);
      this.dbp.catch(() => (this.dbp = null));
    }
    return this.dbp;
  }

  private async q<T = Row[]>(sql: string, vars: Record<string, unknown> = {}): Promise<T> {
    const db = await this.db();
    const res = await db.query(sql, vars).collect();
    return res[res.length - 1] as T;
  }

  private async tx<T = unknown>(sql: string, vars: Record<string, unknown>): Promise<T> {
    const db = await this.db();
    try {
      const res = await db.transaction([new BoundQuery(sql, vars)]);
      return res[res.length - 1] as T;
    } catch (e) {
      if (e instanceof Error && /not_found/.test(e.message)) throw new NotFoundError();
      throw e;
    }
  }

  async createEntry(owner: string, input: EntryInput, embedding?: number[], opts: { causeMessage?: string } = {}): Promise<Entry> {
    const content: Row = { ...toDb(input), owner };
    if (embedding) content.embedding = embedding;
    const row = await this.tx<Row>(
      `LET $n = (CREATE ONLY entry CONTENT $c);
       LET $after = (SELECT * OMIT embedding FROM ONLY $n.id);
       CREATE revision CONTENT { owner: $owner, entry: $n.id, before: NONE, after: $after, cause_message: $cause };
       RETURN (SELECT ${ENTRY_PROJ} FROM ONLY $n.id);`,
      { c: content, owner, cause: opts.causeMessage ?? undefined },
    );
    return toEntry(row);
  }

  async getEntry(owner: string, id: string): Promise<Entry | null> {
    const rows = await this.q(`SELECT ${ENTRY_PROJ} FROM $id WHERE owner = $owner`, { id: eid(id), owner });
    return rows[0] ? toEntry(rows[0]) : null;
  }

  async updateEntry(
    owner: string,
    id: string,
    patch: EntryPatch,
    opts: { causeMessage?: string; embedding?: number[] } = {},
  ): Promise<Entry> {
    // Semantics: null clears a reserved field; attrs replaces the whole object; other fields merge.
    const { attrs, ...rest } = patch;
    const merge: Row = toDb(rest);
    if (opts.embedding) merge.embedding = opts.embedding;
    const clear = CLEARABLE_FIELDS.filter((f) => patch[f] === null);
    const sets = [...clear.map((f) => `${f} = NONE`), ...(attrs !== undefined ? ["attrs = $attrs"] : [])];
    const row = await this.tx<Row>(
      `LET $before = (SELECT * OMIT embedding FROM ONLY $id WHERE owner = $owner);
       IF $before = NONE { THROW "not_found" };
       UPDATE $id MERGE $merge;
       ${sets.length ? `UPDATE $id SET ${sets.join(", ")};` : ""}
       LET $after = (SELECT * OMIT embedding FROM ONLY $id);
       CREATE revision CONTENT { owner: $owner, entry: $id, before: $before, after: $after, cause_message: $cause };
       RETURN (SELECT ${ENTRY_PROJ} FROM ONLY $id);`,
      { id: eid(id), owner, merge, attrs, cause: opts.causeMessage ?? undefined },
    );
    return toEntry(row);
  }

  async softDelete(owner: string, id: string, opts: { causeMessage?: string } = {}): Promise<void> {
    await this.tx(
      `LET $before = (SELECT * OMIT embedding FROM ONLY $id WHERE owner = $owner);
       IF $before = NONE { THROW "not_found" };
       UPDATE $id SET deleted_at = time::now();
       LET $after = (SELECT * OMIT embedding FROM ONLY $id);
       CREATE revision CONTENT { owner: $owner, entry: $id, before: $before, after: $after, cause_message: $cause };
       RETURN NONE;`,
      { id: eid(id), owner, cause: opts.causeMessage ?? undefined },
    );
  }

  async listEntries(owner: string, f: ListFilter): Promise<Entry[]> {
    const where = ["owner = $owner", "deleted_at = NONE"];
    const vars: Row = { owner, limit: f.limit ?? 100 };
    if (f.kind) (where.push("kind = $kind"), (vars.kind = f.kind));
    if (f.status) (where.push("status = $status"), (vars.status = f.status));
    if (f.scheduledFor) (where.push("scheduled_for = $sf"), (vars.sf = f.scheduledFor));
    if (f.dueBefore) (where.push("due_at != NONE AND due_at < $due"), (vars.due = new Date(f.dueBefore)));
    if (f.linkedTo) {
      where.push(
        `id IN array::union(
           (SELECT VALUE in FROM link WHERE out = $lt AND owner = $owner AND deleted_at = NONE),
           (SELECT VALUE out FROM link WHERE in = $lt AND owner = $owner AND deleted_at = NONE))`,
      );
      vars.lt = eid(f.linkedTo);
    }
    const rows = await this.q(
      `SELECT ${ENTRY_PROJ} FROM entry WHERE ${where.join(" AND ")} ORDER BY updated_at DESC LIMIT $limit`,
      vars,
    );
    return rows.map(toEntry);
  }

  async link(owner: string, input: LinkInput, opts: { causeMessage?: string } = {}): Promise<{ id: string }> {
    const row = await this.tx<Row>(
      `LET $ok = (SELECT VALUE id FROM entry WHERE id IN [$from, $to] AND owner = $owner AND deleted_at = NONE);
       IF array::len($ok) != 2 { THROW "not_found" };
       RETURN (RELATE ONLY $from->link->$to CONTENT { owner: $owner, relation: $rel, cause_message: $cause });`,
      { from: eid(input.from), to: eid(input.to), owner, rel: input.relation, cause: opts.causeMessage ?? undefined },
    );
    return { id: key(row.id) };
  }

  async unlink(owner: string, linkId: string): Promise<void> {
    await this.q(`UPDATE $id SET deleted_at = time::now() WHERE owner = $owner AND deleted_at = NONE`, {
      id: new RecordId("link", linkId),
      owner,
    });
  }

  async linksOf(owner: string, entryId: string): Promise<LinkRow[]> {
    const rows = await this.q(
      `SELECT id, in, out, relation, cause_message FROM link
       WHERE owner = $owner AND deleted_at = NONE AND (in = $e OR out = $e)`,
      { owner, e: eid(entryId) },
    );
    return rows.map((r) => {
      const l: LinkRow = { id: key(r.id), from: key(r.in), to: key(r.out), relation: r.relation };
      if (r.cause_message != null) l.cause_message = r.cause_message;
      return l;
    });
  }

  async changesSince(owner: string, cursor: SyncCursor | null, limit: number): Promise<ChangesPage> {
    const vars: Row = { owner, n: limit + 1 };
    let after = "";
    if (cursor) {
      after = "AND (updated_at > <datetime>$ts OR (updated_at = <datetime>$ts AND <string>id > $sid))";
      vars.ts = cursor.ts;
      vars.sid = cursor.id;
    }
    const db = await this.db();
    const [eRows, lRows] = await db
      .query<[Row[], Row[]]>(
        `SELECT ${ENTRY_FIELDS}, <string>id AS k OMIT embedding FROM entry WHERE owner = $owner ${after} ORDER BY updated_at, k LIMIT $n;
         SELECT id, in, out, relation, deleted_at, updated_at, <string>id AS sid, <string>updated_at AS uts, <string>id AS k
           FROM link WHERE owner = $owner ${after} ORDER BY updated_at, k LIMIT $n;`,
        vars,
      )
      .collect();

    type Item = { uts: string; sid: string; e?: Row; l?: Row };
    const items: Item[] = [
      ...eRows.map((r) => ({ uts: r.uts, sid: r.sid, e: r })),
      ...lRows.map((r) => ({ uts: r.uts, sid: r.sid, l: r })),
    ].sort((a, b) => cmpTs(a.uts, b.uts) || (a.sid < b.sid ? -1 : a.sid > b.sid ? 1 : 0));

    const page = items.slice(0, limit);
    const last = page[page.length - 1];
    return {
      entries: page.filter((i) => i.e).map((i) => toEntry(i.e!)),
      links: page.filter((i) => i.l).map((i) => toLinkChange(i.l!)),
      next: last ? { ts: last.uts, id: last.sid } : cursor,
      hasMore: items.length > limit,
    };
  }

  async searchSimilar(
    owner: string,
    vector: number[],
    k: number,
    filter: { kind?: string } = {},
  ): Promise<Array<{ entry: Entry; score: number }>> {
    const kk = Math.max(1, Math.min(100, Math.floor(k)));
    // Over-fetch candidates from the HNSW index, then apply owner/kind/deleted filters.
    const candidates = kk * 10;
    const where = ["owner = $owner", "deleted_at = NONE"];
    const vars: Row = { owner, vec: vector };
    if (filter.kind) (where.push("kind = $kind"), (vars.kind = filter.kind));
    const rows = await this.q(
      `SELECT ${ENTRY_FIELDS}, vector::distance::knn() AS dist OMIT embedding FROM entry
       WHERE embedding <|${candidates},100|> $vec AND ${where.join(" AND ")}
       ORDER BY dist LIMIT ${kk}`,
      vars,
    );
    return rows.map((r) => ({ entry: toEntry(r), score: 1 - Number(r.dist) }));
  }

  async addMessage(
    owner: string,
    m: { role: "user" | "assistant"; content: string; processed?: boolean; model?: string },
  ): Promise<Message> {
    const c: Row = { owner, role: m.role, content: m.content, processed: m.processed ?? true };
    if (m.model) c.model = m.model;
    const rows = await this.q(`CREATE message CONTENT $c RETURN *, <string>created_at AS cts`, { c });
    return toMessage(rows[0]);
  }

  async finishMessage(owner: string, id: string, patch: { processed?: boolean; partial?: boolean; receipt?: Receipt }): Promise<void> {
    const merge: Row = {};
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) merge[k] = v;
    await this.q(`UPDATE $id MERGE $m WHERE owner = $owner`, { id: new RecordId("message", id), m: merge, owner });
  }

  async recentMessages(owner: string, n: number): Promise<Message[]> {
    const rows = await this.q(
      `SELECT *, <string>created_at AS cts, <string>id AS k FROM message WHERE owner = $owner ORDER BY created_at DESC, k DESC LIMIT $n`,
      { owner, n: Math.max(1, Math.min(200, Math.floor(n))) },
    );
    return rows.map(toMessage).reverse();
  }

  async getSettings(owner: string): Promise<Settings> {
    const rows = await this.q(`SELECT * FROM $id`, { id: new RecordId("settings", owner) });
    return toSettings(rows[0]);
  }

  async putSettings(owner: string, patch: Partial<Settings>): Promise<Settings> {
    const merge: Row = { owner };
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) merge[k] = v;
    const rows = await this.q(`UPSERT $id MERGE $m`, { id: new RecordId("settings", owner), m: merge });
    return toSettings(rows[0]);
  }

  async listKinds(owner: string): Promise<KindDef[]> {
    const rows = await this.q(`SELECT name, description, suggested_attrs FROM kind WHERE owner = $owner ORDER BY name`, { owner });
    return rows.map((r) => ({ name: r.name, description: r.description, suggested_attrs: r.suggested_attrs ?? [] }));
  }

  async registerKind(owner: string, k: KindDef, opts: { causeMessage?: string } = {}): Promise<{ created: boolean }> {
    const existing = await this.q(`SELECT VALUE id FROM kind WHERE owner = $owner AND name = $name`, { owner, name: k.name });
    if (existing.length) return { created: false };
    await this.q(`CREATE kind CONTENT $c`, {
      c: { owner, name: k.name, description: k.description, suggested_attrs: k.suggested_attrs ?? [], cause_message: opts.causeMessage ?? undefined },
    });
    return { created: true };
  }

  async revisionsOf(owner: string, entryId: string): Promise<Array<{ cause_message?: string; at: string }>> {
    const rows = await this.q(
      `SELECT cause_message, at, <string>at AS ats FROM revision WHERE owner = $owner AND entry = $e ORDER BY at`,
      { owner, e: eid(entryId) },
    );
    return rows.map((r) => ({ cause_message: r.cause_message ?? undefined, at: r.ats }));
  }

  async changesByMessage(owner: string, messageId: string): Promise<MessageChanges> {
    const db = await this.db();
    const [revs, links, kinds] = await db
      .query<[Row[], RecordId[], string[]]>(
        `SELECT entry, before, after, at, <string>at AS ats FROM revision WHERE owner = $owner AND cause_message = $m ORDER BY at;
         SELECT VALUE id FROM link WHERE owner = $owner AND cause_message = $m;
         SELECT VALUE name FROM kind WHERE owner = $owner AND cause_message = $m;`,
        { owner, m: messageId },
      )
      .collect();
    return {
      revisions: revs.map((r) => ({ entry_id: key(r.entry), before: r.before ?? null, after: r.after ?? null, at: r.ats })),
      links: links.map(key),
      kinds,
    };
  }
}

function toMessage(r: Row): Message {
  const m: Message = {
    id: key(r.id),
    owner: r.owner,
    role: r.role,
    content: r.content,
    processed: r.processed ?? true,
    created_at: r.cts ?? iso(r.created_at)!,
  };
  if (r.receipt != null) m.receipt = r.receipt;
  if (r.partial != null) m.partial = r.partial;
  if (r.model != null) m.model = r.model;
  return m;
}

function toSettings(r: Row | undefined): Settings {
  const s: Settings = { tz: r?.tz ?? "UTC" };
  if (r?.brief_time != null) s.brief_time = r.brief_time;
  if (r?.review_time != null) s.review_time = r.review_time;
  return s;
}

function eid(id: string): RecordId {
  return new RecordId("entry", id);
}

function key(rid: unknown): string {
  return String((rid as RecordId).id);
}

/** Datetimes as ISO strings with full precision; equal-precision strings sort chronologically, but
 * SurrealDB may print different fractional lengths, so compare as normalized nanosecond strings. */
function cmpTs(a: string, b: string): number {
  const na = normTs(a);
  const nb = normTs(b);
  return na < nb ? -1 : na > nb ? 1 : 0;
}
function normTs(s: string): string {
  const m = /^(.*?)(?:\.(\d+))?Z$/.exec(s);
  if (!m) return s;
  return `${m[1]}.${(m[2] ?? "").padEnd(9, "0")}Z`;
}

function toDb(input: Record<string, unknown>): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined || v === null) continue;
    out[k] = (DATE_FIELDS as readonly string[]).includes(k) ? new Date(v as string) : v;
  }
  return out;
}

function iso(v: unknown): string | undefined {
  if (v === undefined || v === null) return undefined;
  return String(v);
}

function toEntry(r: Row): Entry {
  const e: Row = {
    id: key(r.id),
    owner: r.owner,
    kind: r.kind,
    title: r.title,
    body: r.body ?? "",
    attrs: r.attrs ?? {},
    created_at: r.cts ?? iso(r.created_at),
    updated_at: r.uts ?? iso(r.updated_at),
  };
  for (const k of ["status", "priority", "scheduled_for", "source_message"]) if (r[k] != null) e[k] = r[k];
  for (const k of ["due_at", "remind_at", "deleted_at"]) if (r[k] != null) e[k] = iso(r[k]);
  return e as Entry;
}

function toLinkChange(r: Row): LinkChange {
  const l: LinkChange = { id: key(r.id), from: key(r.in), to: key(r.out), relation: r.relation, updated_at: r.uts };
  if (r.deleted_at != null) l.deleted_at = iso(r.deleted_at);
  return l;
}
