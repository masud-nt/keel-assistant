import type { Entry, Link, Message, Op, Settings, SyncResponse } from "@pa/shared";
import { DbError, isKnockOn, type Db, type StatementResult } from "./client";

export type Near = Pick<Entry, "id" | "kind" | "title" | "body" | "due_at" | "scheduled_for"> & { project?: string; score: number };
export type Embeddable = Pick<Entry, "id" | "kind" | "title" | "body" | "attrs">;

export type Store = {
  /** Saves the phone's changes and returns everything newer than the cursor, in one round trip. */
  sync(owner: string, ops: Op[], cursor: string | null, limit: number): Promise<SyncResponse>;
  unembedded(owner: string, limit: number): Promise<Embeddable[]>;
  setEmbeddings(owner: string, items: Array<{ id: string; embedding: number[] }>): Promise<void>;
  /** The memories closest in meaning. */
  nearest(owner: string, vector: number[], k: number): Promise<Near[]>;
  /** Forgets every embedding, so they are made again (after changing the embedding model). */
  resetEmbeddings(owner: string): Promise<void>;
  /** Removes everything someone has stored, for good. */
  erase(owner: string): Promise<void>;
};

type Row = Record<string, any>;

const TEXT_FIELDS = ["kind", "title", "body", "status", "priority", "scheduled_for", "source_message"] as const;
const TIME_FIELDS = ["due_at", "remind_at"] as const;

/** The statements that save one change. `o` is how the statements refer to it. */
function statements(op: Op, i: number): string[] {
  const o = `$ops[${i}]`;
  const guard = (id: string) => `IF ${id}.owner != NONE AND ${id}.owner != $owner { THROW "forbidden" }`;
  switch (op.t) {
    case "entry": {
      const { set } = op;
      const id = `$e${i}`;
      const sets = ["owner = $owner", `created_at = created_at ?? <datetime>${o}.at`];
      for (const f of TEXT_FIELDS) {
        if (set[f] === null) sets.push(`${f} = NONE`);
        else if (set[f] !== undefined) sets.push(`${f} = ${o}.set.${f}`);
      }
      for (const f of TIME_FIELDS) {
        if (set[f] === null) sets.push(`${f} = NONE`);
        else if (set[f] !== undefined) sets.push(`${f} = <datetime>${o}.set.${f}`);
      }
      if (set.attrs) sets.push(`attrs = object::remove(object::extend(attrs ?? {}, ${o}.keep), ${o}.gone)`);
      if (set.deleted !== undefined) sets.push(`deleted_at = ${set.deleted ? "time::now()" : "NONE"}`);
      if (set.title !== undefined || set.body !== undefined || set.kind !== undefined || set.attrs) sets.push("embedding = NONE");
      return [
        `LET ${id} = type::record("entry", ${o}.id)`,
        `LET $b${i} = (SELECT * OMIT embedding FROM ONLY ${id})`,
        guard(`$b${i}`),
        `UPSERT ${id} SET ${sets.join(", ")} RETURN NONE`,
        `CREATE revision CONTENT { owner: $owner, entry: ${id}, before: $b${i}, after: (SELECT * OMIT embedding FROM ONLY ${id}), cause_message: ${o}.cause } RETURN NONE`,
      ];
    }
    case "link": {
      const deleted = op.deleted ? "time::now()" : "NONE";
      return [
        guard(`type::record("link", ${o}.id)`),
        `INSERT RELATION INTO link [{ id: type::record("link", ${o}.id), in: type::record("entry", ${o}.from), out: type::record("entry", ${o}.to), relation: ${o}.relation, owner: $owner, cause_message: ${o}.cause, created_at: <datetime>${o}.at, deleted_at: ${deleted} }] ON DUPLICATE KEY UPDATE deleted_at = ${deleted} RETURN NONE`,
      ];
    }
    case "message":
      return [
        guard(`type::record("message", ${o}.id)`),
        // The newer fields are only named when they are used, so this also works on a database that hasn't been moved on yet.
        op.deleted
          ? `UPSERT type::record("message", ${o}.id) SET owner = $owner, role = ${o}.role, content = "", receipt = NONE, deleted_at = time::now(), created_at = created_at ?? <datetime>${o}.at RETURN NONE`
          : `UPSERT type::record("message", ${o}.id) SET owner = $owner, role = ${o}.role, content = ${o}.content, receipt = ${o}.receipt, model = ${o}.model, ${op.thread ? `thread = ${o}.thread, ` : ""}processed = true, created_at = created_at ?? <datetime>${o}.at RETURN NONE`,
      ];
    case "settings":
      return [`UPSERT type::record("settings", $owner) MERGE object::extend(${o}.set, { owner: $owner }) RETURN NONE`];
  }
}

const transaction = (parts: string[]) => `BEGIN; ${parts.map((s) => `${s};`).join(" ")} COMMIT;`;

/**
 * What the database says to a change it will never take. The phone lets go of those, so nothing else may be called one:
 * after any other error it keeps its changes and sends them again.
 */
const REFUSED = /forbidden|must conform|couldn't coerce|could not cast|no such field|incorrect arguments/i;
/** A field this server knows and the database doesn't yet: the schema is still on its way, and trying again will help. */
const AHEAD = /no such field/i;
const refused = (op: Op | undefined, error: string) => REFUSED.test(error) && !((!op || op.t === "message") && AHEAD.test(error));
/** Two requests touched the same thing at once: an edit, say, and the embedding of the one before. */
const COLLIDED = /transaction conflict|can be retried/i;
const TRIES = 6;

async function untilClear(run: () => Promise<StatementResult[]>): Promise<StatementResult[]> {
  for (let n = 1; ; n++) {
    const results = await run();
    if (n === TRIES || !results.some((r) => r.error !== undefined && COLLIDED.test(r.error))) return results;
    await new Promise((resolve) => setTimeout(resolve, 20 * n * (1 + Math.random())));
  }
}

/** The errors that say something, without the ones that only follow from them. */
function causes(results: StatementResult[]): string[] {
  const errors = results.flatMap((r) => (r.error === undefined ? [] : [r.error]));
  const real = errors.filter((e) => !isKnockOn(e));
  return real.length ? real : errors;
}

const KEYS = "record::id(id) AS key, <string>id AS sid, <string>updated_at AS uts";
const PULLS = 4;
function pullSql(cursor: Cursor | null): string {
  const after = cursor ? "AND (updated_at > <datetime>$ts OR (updated_at = <datetime>$ts AND <string>id > $sid))" : "";
  const from = (table: string, fields: string, omit = "") => `SELECT ${fields}, ${KEYS} ${omit} FROM ${table} WHERE owner = $owner ${after} ORDER BY updated_at, sid LIMIT $n;`;
  return [
    from("entry", "*", "OMIT embedding"),
    from("link", "record::id(in) AS from_id, record::id(out) AS to_id, relation, deleted_at, updated_at"),
    from("message", "*"),
    `SELECT * FROM type::record("settings", $owner);`,
  ].join("\n");
}

export function createStore(db: Db): Store {
  return {
    async sync(owner, ops, cursorText, limit) {
      const cursor = readCursor(cursorText);
      const vars = { owner, ops: ops.map(prepare), n: limit + 1, ts: cursor?.ts, sid: cursor?.id };
      const pull = pullSql(cursor);
      const parts = ops.map(statements);

      const save = (sql: string) => untilClear(() => db.run(sql + pull, vars));
      let results = await save(ops.length ? transaction(parts.flat()) : "");
      const rejected: string[] = [];
      const failed = causes(results.slice(0, -PULLS));
      if (failed.length) {
        if (!failed.some((e) => refused(undefined, e))) throw new DbError(failed[0]);
        // One bad change undid the whole batch. Save each on its own, to keep the good ones and name the bad.
        results = await save(parts.map(transaction).join(" "));
        let at = 0;
        ops.forEach((op, i) => {
          const size = parts[i].length + 2;
          const errors = causes(results.slice(at, at + size));
          at += size;
          if (!errors.length) return;
          if (!refused(op, errors[0])) throw new DbError(errors[0]);
          console.warn("change refused", op.t, errors[0]);
          rejected.push(op.t === "settings" ? "settings" : op.id);
        });
      }

      const [entries, links, messages, settings] = results.slice(-PULLS).map((r) => {
        if (r.error !== undefined) throw new Error(r.error);
        return r.result as Row[];
      });
      type Item = { uts: string; sid: string; entry?: Entry; link?: Link; message?: Message };
      const items: Item[] = [
        ...entries.map((r) => ({ uts: r.uts, sid: r.sid, entry: toEntry(r) })),
        ...links.map((r) => ({ uts: r.uts, sid: r.sid, link: toLink(r) })),
        ...messages.map((r) => ({ uts: r.uts, sid: r.sid, message: toMessage(r) })),
      ].sort((a, b) => compare(sortable(a.uts), sortable(b.uts)) || compare(a.sid, b.sid));
      const page = items.slice(0, limit);
      const last = page[page.length - 1];
      return {
        rejected,
        entries: page.flatMap((i) => i.entry ?? []),
        links: page.flatMap((i) => i.link ?? []),
        messages: page.flatMap((i) => i.message ?? []),
        settings: toSettings(settings[0]),
        cursor: last ? writeCursor({ ts: last.uts, id: last.sid }) : cursorText,
        more: items.length > limit,
      };
    },

    async unembedded(owner, limit) {
      const [rows] = await db.query<[Row[]]>(
        `SELECT record::id(id) AS id, kind, title, body, attrs, updated_at FROM entry WHERE owner = $owner AND embedding = NONE AND deleted_at = NONE ORDER BY updated_at DESC LIMIT $limit;`,
        { owner, limit },
      );
      return rows.map(({ id, kind, title, body, attrs }) => ({ id, kind, title, body, attrs }));
    },

    async setEmbeddings(owner, items) {
      if (!items.length) return;
      await db.query(`FOR $x IN $items { UPDATE type::record("entry", $x.id) SET embedding = $x.embedding WHERE owner = $owner RETURN NONE };`, { owner, items });
    },

    async nearest(owner, vector, k) {
      const n = Math.max(1, Math.min(20, Math.floor(k)));
      // The conditions apply while the index is searched, so other people's entries don't use up the places.
      const [rows] = await db.query<[Row[]]>(
        `SELECT record::id(id) AS id, kind, title, body, due_at, scheduled_for,
           (->(link WHERE relation = "part_of" AND deleted_at = NONE)->(entry WHERE owner = $owner).title)[0] AS project,
           vector::distance::knn() AS distance
         FROM entry WHERE embedding <|${n},100|> $vector AND owner = $owner AND deleted_at = NONE ORDER BY distance LIMIT ${n};`,
        { owner, vector },
      );
      return rows.map(({ distance, ...r }) => ({ ...(compact(r) as Near), score: 1 - Number(distance) }));
    },

    async resetEmbeddings(owner) {
      await db.query(`UPDATE entry SET embedding = NONE WHERE owner = $owner AND embedding != NONE RETURN NONE;`, { owner });
    },

    async erase(owner) {
      const everything = ["revision", "link", "message", "kind", "settings", "entry"].map((table) => `DELETE ${table} WHERE owner = $owner RETURN NONE`);
      await db.query(transaction(everything), { owner });
    },
  };
}

/** JSON has no "missing", so removed attributes travel as a list of names. */
function prepare(op: Op): Row {
  if (op.t !== "entry" || !op.set.attrs) return op;
  const pairs = Object.entries(op.set.attrs);
  return { ...op, keep: Object.fromEntries(pairs.filter(([, v]) => v !== null)), gone: pairs.filter(([, v]) => v === null).map(([k]) => k) };
}

const compact = (r: Row): Row => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null && v !== undefined));
/** The database prints nanoseconds, which some phones can't parse. */
const millis = (ts: string): string => new Date(ts.replace(/(\.\d{3})\d+/, "$1")).toISOString();

function toEntry({ key, sid, uts, owner, ...r }: Row): Entry {
  return compact({ ...r, id: key, created_at: millis(r.created_at), updated_at: millis(uts), deleted_at: r.deleted_at && millis(r.deleted_at) }) as Entry;
}
function toLink(r: Row): Link {
  return compact({ id: r.key, from: r.from_id, to: r.to_id, relation: r.relation, updated_at: millis(r.uts), deleted_at: r.deleted_at && millis(r.deleted_at) }) as Link;
}
function toMessage({ key, sid, uts, owner, ...r }: Row): Message {
  return compact({ ...r, id: key, created_at: millis(r.created_at), updated_at: millis(uts), deleted_at: r.deleted_at && millis(r.deleted_at) }) as Message;
}
function toSettings(r: Row | undefined): Settings {
  return compact({ tz: r?.tz ?? "UTC", brief_time: r?.brief_time, review_time: r?.review_time }) as Settings;
}

type Cursor = { ts: string; id: string };
const writeCursor = (c: Cursor): string => btoa(JSON.stringify(c)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export class BadCursorError extends Error {}
function readCursor(text: string | null): Cursor | null {
  if (!text) return null;
  try {
    const c = JSON.parse(atob(text.replace(/-/g, "+").replace(/_/g, "/"))) as Cursor;
    if (typeof c.id === "string" && !Number.isNaN(Date.parse(c.ts.replace(/(\.\d{3})\d+/, "$1")))) return c;
  } catch {
    // Not one of ours.
  }
  throw new BadCursorError("invalid cursor");
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Timestamps come with 0 to 9 decimals. Padded, they sort as text. */
const sortable = (ts: string): string => {
  const [whole, fraction = ""] = ts.replace(/Z$/, "").split(".");
  return `${whole}.${fraction.padEnd(9, "0")}`;
};
