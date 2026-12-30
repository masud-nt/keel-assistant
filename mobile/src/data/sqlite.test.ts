import { DatabaseSync } from "node:sqlite";
import type { Entry } from "@pa/shared";
import { sqliteStorage, type Sql } from "./sqlite";

const AT = "2026-12-30T05:00:00.000Z";
const e = (id: string, title = id): Entry => ({ id, kind: "note", title, created_at: AT, updated_at: AT });

/** The same small interface the phone gives us, on top of Node's own SQLite. */
function open(db = new DatabaseSync(":memory:")): Sql {
  return {
    exec: (sql) => db.exec(sql),
    all: (sql) => db.prepare(sql).all() as never[],
    prepare: (sql) => {
      const s = db.prepare(sql);
      return (...params) => Number(s.run(...(params as string[])).lastInsertRowid);
    },
    transaction(fn) {
      db.exec("BEGIN");
      try {
        fn();
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

it("starts empty and remembers everything it is given", () => {
  const db = new DatabaseSync(":memory:");
  const s = sqliteStorage(open(db));
  expect(s.load()).toEqual({ entries: [], links: [], messages: [], outbox: [] });
  const seqs = s.write({
    entries: [e("a"), e("b")],
    links: [{ id: "l", from: "a", to: "b", relation: "part_of" }],
    messages: [{ id: "m", role: "user", content: "it's", created_at: AT, state: "queued" }],
    settings: { tz: "Asia/Dhaka" },
    draft: { text: "half a", photos: [] },
    cursor: "c1",
    push: [{ t: "settings", set: { tz: "UTC" }, at: AT }, { t: "entry", id: "a", set: { title: "x" }, at: AT }],
  });
  s.write({ entries: [e("a", "changed")], sent: [seqs[0]] });
  const again = sqliteStorage(open(db)).load();
  expect(again.entries.map((x) => x.title).sort()).toEqual(["b", "changed"]);
  expect(again.outbox).toEqual([{ seq: seqs[1], op: { t: "entry", id: "a", set: { title: "x" }, at: AT } }]);
  expect(again).toMatchObject({ settings: { tz: "Asia/Dhaka" }, draft: { text: "half a" }, cursor: "c1", links: [{ id: "l" }], messages: [{ content: "it's" }] });
});
it("a reset keeps unsent changes and messages still waiting for an answer", () => {
  const s = sqliteStorage(open());
  s.write({
    entries: [e("a")],
    messages: [{ id: "m1", role: "user", content: "old", created_at: AT }, { id: "m2", role: "user", content: "waiting", created_at: AT, state: "queued" }],
    push: [{ t: "entry", id: "a", set: {}, at: AT }],
  });
  s.write({ reset: true, entries: [e("z")], cursor: null });
  const r = s.load();
  expect([r.entries.map((x) => x.id), r.messages.map((m) => m.id), r.outbox.length, r.cursor]).toEqual([["z"], ["m2"], 1, null]);
});
it("numbers keep rising after the outbox is emptied", () => {
  const s = sqliteStorage(open());
  const [first] = s.write({ push: [{ t: "settings", set: {}, at: AT }] });
  s.write({ sent: [first] });
  const [second] = s.write({ push: [{ t: "settings", set: {}, at: AT }] });
  expect(second).toBeGreaterThan(first);
});
it("a failed write changes nothing", () => {
  const db = open();
  const s = sqliteStorage(db);
  s.write({ entries: [e("a")] });
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  expect(() => s.write({ entries: [e("b"), { ...e("c"), attrs: circular }] })).toThrow();
  expect(s.load().entries.map((x) => x.id)).toEqual(["a"]);
});
it("one unreadable row doesn't lose the rest", () => {
  const db = open();
  const s = sqliteStorage(db);
  s.write({ entries: [e("a"), e("b")] });
  db.exec("UPDATE entries SET json = '{' WHERE id = 'a'");
  expect(s.load().entries.map((x) => x.id)).toEqual(["b"]);
});
