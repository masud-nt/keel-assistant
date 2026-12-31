import { describe, it, expect, beforeAll } from "vitest";
import { applySet, idFromBytes, type Entry, type EntrySet, type Op } from "@pa/shared";
import { createDb, type Db } from "../../src/db/client";
import { SCHEMA } from "../../src/db/schema";
import { createStore, type Store } from "../../src/db/store";
import { freshDb } from "../helpers/surreal";

const newId = () => idFromBytes(crypto.getRandomValues(new Uint8Array(20)));
const at = "2026-12-30T05:00:00.000Z";
let db: Db;
let store: Store;
beforeAll(async () => {
  db = createDb(await freshDb());
  store = createStore(db);
});
let n = 0;
const someone = () => `user${++n}`;
const add = (id: string, set: EntrySet): Op => ({ t: "entry", id, set, at });
const all = (owner: string) => store.sync(owner, [], null, 500);

describe("sync", () => {
  it("saves entries, links, messages and settings, and gives them back", async () => {
    const me = someone();
    const [t, p, l, m] = [newId(), newId(), newId(), newId()];
    const r = await store.sync(me, [
      add(p, { kind: "project", title: "B" }),
      add(t, { kind: "task", title: "Deck", status: "open", due_at: "2026-12-31T17:00:00+06:00", scheduled_for: "2026-12-30", attrs: { people: ["Rafi"], gone: null } }),
      { t: "link", id: l, from: t, to: p, relation: "part_of", at },
      { t: "message", id: m, role: "user", content: "hi", receipt: { changes: [], summary: "", undone: true }, at },
      { t: "settings", set: { tz: "Asia/Dhaka", brief_time: "08:30" }, at },
    ], null, 100);
    expect(r.rejected).toEqual([]);
    const got = r.entries.find((e) => e.id === t)!;
    expect(got).toMatchObject({ kind: "task", title: "Deck", status: "open", due_at: "2026-12-31T11:00:00Z", scheduled_for: "2026-12-30", attrs: { people: ["Rafi"] } });
    expect(got.attrs).not.toHaveProperty("gone");
    expect(Date.parse(got.created_at)).toBe(Date.parse(at));
    expect(got.updated_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(r.links).toMatchObject([{ id: l, from: t, to: p, relation: "part_of" }]);
    expect(r.messages).toMatchObject([{ id: m, role: "user", content: "hi", receipt: { undone: true } }]);
    expect(r.settings).toEqual({ tz: "Asia/Dhaka", brief_time: "08:30" });
    expect(r.more).toBe(false);
  });
  it("sending the same changes twice changes nothing the second time", async () => {
    const me = someone();
    const [a, b, l] = [newId(), newId(), newId()];
    const ops: Op[] = [add(a, { kind: "task", title: "x" }), add(b, { kind: "project", title: "P" }), { t: "link", id: l, from: a, to: b, relation: "part_of", at }];
    await store.sync(me, ops, null, 100);
    const r = await store.sync(me, ops, null, 100);
    expect([r.entries.length, r.links.length, r.rejected.length]).toEqual([2, 1, 0]);
  });
  it("pages through everything without gaps or repeats", async () => {
    const me = someone();
    const ids = Array.from({ length: 23 }, newId);
    await store.sync(me, ids.map((id, i) => add(id, { kind: "note", title: `n${i}` })), null, 1);
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 20; i++) {
      const r = await store.sync(me, [], cursor, 5);
      seen.push(...r.entries.map((e) => e.id));
      cursor = r.cursor;
      if (!r.more) break;
    }
    expect(seen.sort()).toEqual([...ids].sort());
    const quiet = await store.sync(me, [], cursor, 5);
    expect([quiet.entries.length, quiet.cursor]).toEqual([0, cursor]);
  });
  it("keeps the good changes when one is bad, and says which was refused", async () => {
    const me = someone();
    const [good, ghost] = [newId(), newId()];
    const r = await store.sync(me, [add(good, { kind: "task", title: "ok" }), add(ghost, { status: "done" })], null, 100);
    expect(r.rejected).toEqual([ghost]);
    expect(r.entries.map((e) => e.id)).toEqual([good]);
  });
  it("tries again when two requests touch the same thing at once", async () => {
    const me = someone();
    const id = newId();
    await store.sync(me, [add(id, { kind: "task", title: "start" })], null, 1);
    for (let round = 0; round < 4; round++) {
      const answers = await Promise.all([1, 2, 3, 4].map((i) => store.sync(me, [add(id, { title: `round ${round} edit ${i}` }), add(newId(), { kind: "note", title: "n" })], null, 1)));
      expect(answers.flatMap((r) => r.rejected)).toEqual([]);
    }
    expect((await all(me)).entries).toHaveLength(17);
  });
  it("only a change that can never be saved is refused. Anything else fails, and the phone keeps it", async () => {
    // Saving fails, reading works.
    const broken = (error: string) =>
      createStore({ ...db, run: async (sql) => { const n = sql.split(";").filter((s) => s.trim()).length; return Array.from({ length: n }, (_, i) => (i < n - 4 ? { error } : { result: [] })); } });
    for (const e of ["The query was not executed because it exceeded the timeout: 5s", "There was a problem with the underlying datastore", "Cannot COMMIT: Transaction conflict: Write conflict, retry the transaction. This transaction can be retried"])
      await expect(broken(e).sync(someone(), [add(newId(), { kind: "note", title: "n" })], null, 1), e).rejects.toThrow(e.slice(0, 20));
  });
  it("never lets one owner change or read another's memory", async () => {
    const [me, other] = [someone(), someone()];
    const id = newId();
    await store.sync(other, [add(id, { kind: "task", title: "private" }), { t: "message", id, role: "user", content: "secret", at }], null, 100);
    const r = await store.sync(me, [add(id, { title: "stolen" }), { t: "message", id, role: "user", content: "stolen", at }], null, 100);
    expect(r.rejected).toEqual([id, id]);
    expect(r.entries).toEqual([]);
    expect((await all(other)).entries[0].title).toBe("private");
    expect((await all(other)).messages[0].content).toBe("secret");
  });
  it("keeps titles and messages that look like dates or records", async () => {
    const me = someone();
    const id = newId();
    const r = await store.sync(me, [add(id, { kind: "note", title: "2026-12-31", body: "person:rafi" }), { t: "message", id, role: "user", content: "2027-01-01", at }], null, 10);
    expect(r.entries[0]).toMatchObject({ title: "2026-12-31", body: "person:rafi" });
    expect(r.messages[0].content).toBe("2027-01-01");
  });
  it("removes and restores entries and links", async () => {
    const me = someone();
    const [a, b, l] = [newId(), newId(), newId()];
    const link = (deleted?: boolean): Op => ({ t: "link", id: l, from: a, to: b, relation: "part_of", at, deleted });
    await store.sync(me, [add(a, { kind: "task", title: "x" }), add(b, { kind: "project", title: "P" }), link()], null, 100);
    let r = await store.sync(me, [add(a, { deleted: true }), link(true)], null, 100);
    expect(r.entries.find((e) => e.id === a)!.deleted_at).toBeTruthy();
    expect(r.links[0].deleted_at).toBeTruthy();
    r = await store.sync(me, [add(a, { deleted: false }), link(false)], null, 100);
    expect(r.entries.find((e) => e.id === a)!.deleted_at).toBeUndefined();
    expect(r.links[0].deleted_at).toBeUndefined();
  });
  it("keeps the history of every change", async () => {
    const me = someone();
    const id = newId();
    await store.sync(me, [add(id, { kind: "task", title: "one" })], null, 10);
    await store.sync(me, [{ t: "entry", id, set: { title: "two" }, at, cause: "m9" }], null, 10);
    const [rows] = await db.query<[Array<{ before?: Entry; after: Entry; cause_message?: string }>]>(`SELECT before, after, cause_message, at FROM revision WHERE owner = $me ORDER BY at`, { me });
    expect(rows.map((r) => [r.before?.title, r.after.title, r.cause_message ?? undefined])).toEqual([[undefined, "one", undefined], ["one", "two", "m9"]]);
  });
});

describe("the server and the phone apply changes the same way", () => {
  it("over a run of random edits", async () => {
    const me = someone();
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];
    const randomSet = (): EntrySet => {
      const s: Record<string, unknown> = {};
      if (Math.random() < 0.3) s.title = `t${Math.floor(Math.random() * 99)}`;
      if (Math.random() < 0.3) s.body = pick(["", "note", "a\nb"]);
      if (Math.random() < 0.4) s.status = pick(["open", "done", "waiting", null]);
      if (Math.random() < 0.3) s.priority = pick(["urgent", "low", null]);
      if (Math.random() < 0.3) s.due_at = pick(["2026-12-31T11:00:00Z", null]);
      if (Math.random() < 0.3) s.scheduled_for = pick(["2026-12-31", "2027-01-05", null]);
      if (Math.random() < 0.5) s.attrs = { [pick(["a", "b", "c"])]: pick([1, "x", [1, 2], { k: null }, null]) };
      if (Math.random() < 0.15) s.deleted = pick([true, false]);
      return s as EntrySet;
    };
    const ids = Array.from({ length: 6 }, newId);
    const phone = new Map<string, Entry>();
    const ops: Op[] = [];
    const push = (id: string, set: EntrySet) => {
      ops.push(add(id, set));
      phone.set(id, applySet(phone.get(id), id, set, at));
    };
    ids.forEach((id) => push(id, { kind: "task", title: "start", ...randomSet() }));
    for (let i = 0; i < 90; i++) push(pick(ids), randomSet());
    for (let i = 0; i < ops.length; i += 40) expect((await store.sync(me, ops.slice(i, i + 40), null, 1)).rejected).toEqual([]);

    const plain = (e: Entry) => ({ ...e, body: e.body ?? "", attrs: e.attrs ?? {}, created_at: 0, updated_at: 0, deleted_at: !!e.deleted_at });
    const server = new Map((await all(me)).entries.map((e) => [e.id, plain(e)]));
    for (const id of ids) expect(server.get(id)).toEqual(plain(phone.get(id)!));
  });
});

describe("finding by meaning", () => {
  const vec = (i: number) => Array.from({ length: 768 }, (_, k) => (k === i ? 1 : 0.001));
  it("lists what has no embedding yet, stores it, and finds the nearest", async () => {
    const me = someone();
    const [a, b, p, gone] = [newId(), newId(), newId(), newId()];
    await store.sync(me, [
      add(a, { kind: "person", title: "Rafi", body: "Shipping" }), add(b, { kind: "note", title: "Other" }), add(p, { kind: "project", title: "D" }), add(gone, { kind: "note", title: "old", deleted: true }),
      { t: "link", id: newId(), from: a, to: p, relation: "part_of", at },
    ], null, 10);
    const todo = await store.unembedded(me, 10);
    expect(todo.map((e) => e.id).sort()).toEqual([a, b, p].sort());
    await store.setEmbeddings(me, [{ id: a, embedding: vec(1) }, { id: b, embedding: vec(2) }, { id: p, embedding: vec(3) }]);
    expect(await store.unembedded(me, 10)).toEqual([]);
    const hits = await store.nearest(me, vec(1), 2);
    expect(hits[0]).toMatchObject({ id: a, kind: "person", title: "Rafi", body: "Shipping", project: "D" });
    expect(hits[0].score).toBeGreaterThan(0.95);
    expect(hits).toHaveLength(2);
    await store.sync(me, [add(a, { status: "open" })], null, 1);
    expect(await store.unembedded(me, 10)).toEqual([]);
    await store.sync(me, [add(a, { title: "Rafi Ahmed" })], null, 1);
    expect((await store.unembedded(me, 10)).map((e) => e.id)).toEqual([a]);
  });
  it("finds someone's few memories among many closer ones of other people", async () => {
    const [me, other] = [someone(), someone()];
    const theirs = Array.from({ length: 300 }, () => newId());
    await store.sync(other, theirs.map((id) => add(id, { kind: "note", title: "theirs" })), null, 1);
    await store.setEmbeddings(other, theirs.map((id, i) => ({ id, embedding: vec(5).map((x, k) => x + (k === i ? 0.01 : 0)) })));
    const [a, b] = [newId(), newId()];
    await store.sync(me, [add(a, { kind: "note", title: "mine" }), add(b, { kind: "note", title: "also mine" })], null, 1);
    await store.setEmbeddings(me, [{ id: a, embedding: vec(6) }, { id: b, embedding: vec(7) }]);
    expect((await store.nearest(me, vec(5), 2)).map((h) => h.title).sort()).toEqual(["also mine", "mine"]);
  });
  it("never names a project that belongs to someone else", async () => {
    const [me, other] = [someone(), someone()];
    const [a, p] = [newId(), newId()];
    await store.sync(other, [add(p, { kind: "project", title: "Their secret" })], null, 1);
    await store.sync(me, [add(a, { kind: "note", title: "mine" }), { t: "link", id: newId(), from: a, to: p, relation: "part_of", at }], null, 1).catch(() => {});
    await store.setEmbeddings(me, [{ id: a, embedding: vec(9) }]);
    expect(JSON.stringify(await store.nearest(me, vec(9), 1))).not.toContain("secret");
  });
});

describe("removing someone", () => {
  it("removes all their data and nobody else's", async () => {
    const [me, other] = [someone(), someone()];
    for (const who of [me, other]) {
      const [a, p] = [newId(), newId()];
      await store.sync(who, [add(a, { kind: "task", title: "first" }), add(p, { kind: "project", title: "P" }), { t: "link", id: newId(), from: a, to: p, relation: "part_of", at }], null, 1);
      await store.sync(who, [add(a, { title: "second" })], null, 1);
    }
    const count = async (who: string) => {
      const tables = ["entry", "link", "message", "revision", "settings", "kind"];
      const rows = await Promise.all(tables.map((t) => db.query<[Array<{ n: number }>]>(`SELECT count() AS n FROM ${t} WHERE owner = $who GROUP ALL;`, { who })));
      return Object.fromEntries(tables.map((t, i) => [t, rows[i][0][0]?.n ?? 0]));
    };
    const before = await count(other);
    expect(before).toMatchObject({ entry: 2, link: 1 });
    expect(before.revision).toBeGreaterThan(0);
    await store.erase(me);
    expect(Object.values(await count(me)).every((n) => n === 0)).toBe(true);
    expect(await count(other)).toEqual(before);
    // Nobody is left with nothing to remove twice.
    await store.erase(me);
  });
});

it("keeps when things were done, from before that was written down", async () => {
  const me = someone();
  const ids = [newId(), newId(), newId()];
  await store.sync(me, [add(ids[0], { kind: "task", title: "old", status: "done" }), add(ids[1], { kind: "task", title: "new", status: "done", attrs: { done_at: "2026-12-01T10:00:00Z" } }), add(ids[2], { kind: "task", title: "open", status: "open" })], null, 1);
  const before = (await all(me)).entries.find((e) => e.id === ids[0])!.updated_at;
  await new Promise((r) => setTimeout(r, 2100));
  await db.query(SCHEMA);
  const after = (await all(me)).entries;
  const doneAt = (i: number) => after.find((e) => e.id === ids[i])!.attrs?.done_at as string | undefined;
  expect(Date.parse(doneAt(0)!)).toBe(Math.floor(Date.parse(before) / 1000) * 1000);
  expect([doneAt(1), doneAt(2)]).toEqual(["2026-12-01T10:00:00Z", undefined]);
  // Applying the schema again changes nothing.
  const seen = after.find((e) => e.id === ids[0])!.updated_at;
  await db.query(SCHEMA);
  expect((await all(me)).entries.find((e) => e.id === ids[0])!.updated_at).toBe(seen);
});

describe("conversations and things that go on", () => {
  it("a message keeps its conversation, also when it is saved again without one, and its words go for good", async () => {
    const me = someone();
    const [m, th] = [newId(), newId()];
    await store.sync(me, [{ t: "message", id: m, role: "user", content: "secret", thread: th, at }], null, 100);
    await store.sync(me, [{ t: "message", id: m, role: "user", content: "secret", at }], null, 100);
    expect((await all(me)).messages[0]).toMatchObject({ thread: th, content: "secret" });
    const r = await store.sync(me, [{ t: "message", id: m, role: "user", content: "", deleted: true, at }], null, 100);
    expect(r.rejected).toEqual([]);
    expect(r.messages[0]).toMatchObject({ content: "" });
    expect(r.messages[0].deleted_at).toBeTruthy();
  });
  it("whatever goes on comes back as it went in", async () => {
    const me = someone();
    const id = newId();
    const attrs = {
      check: { slots: [{ name: "dinner", at: "20:00" }], marks: { "2026-12-30": [null, 1, 0] } },
      log: { unit: "taka", rows: [[at, 120.5]] },
      timer: { secs: 360, end: at },
      f_phone: "01711 000000",
      roles: { abc: "CEO" },
      html: "<p>$x `a` \\n</p><script>1</script>",
      data: { list: [{ a: null }], n: 0 },
    };
    const r = await store.sync(me, [add(id, { kind: "habit", title: "x", attrs })], null, 100);
    expect(r.rejected).toEqual([]);
    expect(r.entries[0].attrs).toEqual(attrs);
  });
});

it("keeps a message for later when the database hasn't got the new fields yet", async () => {
  const conn = await freshDb();
  const old = createDb(conn);
  await old.query("REMOVE FIELD thread ON message; REMOVE FIELD deleted_at ON message;");
  const id = newId();
  const send = () => createStore(old).sync("a", [{ t: "message", id, role: "user", content: "hi", thread: newId(), at }], null, 10);
  await expect(send()).rejects.toThrow(/no such field/i);
  expect((await createStore(old).sync("a", [{ t: "message", id: newId(), role: "user", content: "main", at }], null, 10)).rejected).toEqual([]);
  await old.query(SCHEMA);
  expect((await send()).rejected).toEqual([]);
});
