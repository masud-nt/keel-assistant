import { applySet, type Entry, type Op, type SyncRequest, type SyncResponse } from "@pa/shared";
import { ApiError } from "../api/http";
import { createData, type Data } from "./data";
import { memoryStorage, type Storage } from "./storage";

const AT = "2026-12-30T05:00:00.000Z";
const row = (id: string, p: Partial<Entry> = {}): Entry => ({ id, kind: "task", title: id, status: "open", created_at: AT, updated_at: AT, ...p });

/** A server that keeps entries and answers like the real one. */
function fakeServer(initial: Entry[] = []) {
  const entries = new Map(initial.map((e) => [e.id, e]));
  const requests: SyncRequest[] = [];
  let version = 0;
  const seen = new Map<string, number>([...entries.keys()].map((id) => [id, ++version]));
  const server = {
    entries,
    requests,
    refuse: new Set<string>(),
    fail: null as Error | null,
    /** Runs while a request is on its way. */
    during: null as (() => void) | null,
    pageSize: 100,
    put(e: Entry) {
      entries.set(e.id, e);
      seen.set(e.id, ++version);
    },
    async sync(req: SyncRequest): Promise<SyncResponse> {
      requests.push(req);
      if (server.fail) throw server.fail;
      if (req.ops.some((o) => o.t === "entry" && o.set.title === "malformed")) throw new ApiError(400, "bad");
      const rejected: string[] = [];
      for (const op of req.ops) {
        if (op.t !== "entry") continue;
        if (server.refuse.has(op.id)) rejected.push(op.id);
        else server.put(applySet(entries.get(op.id), op.id, op.set, op.at));
      }
      const after = Number(req.cursor ?? 0);
      const news = [...entries.values()].filter((e) => seen.get(e.id)! > after).sort((a, b) => seen.get(a.id)! - seen.get(b.id)!);
      const page = news.slice(0, server.pageSize);
      server.during?.();
      server.during = null;
      return { rejected, entries: page, links: [], messages: [], settings: { tz: "Asia/Dhaka", brief_time: "08:00" }, cursor: page.length ? String(seen.get(page[page.length - 1].id)) : req.cursor, more: news.length > page.length };
    },
  };
  return server;
}

let storage: Storage;
const make = (server: { sync(r: SyncRequest): Promise<SyncResponse> }): Data => {
  let n = 0;
  return createData({ storage, sync: (r) => server.sync(r), now: () => new Date(AT), newId: () => `n${++n}`, schedule: () => {} });
};
beforeEach(() => {
  storage = memoryStorage();
});
const titles = (d: Data) => [...d.get().entries.values()].map((e) => e.title).sort();

describe("editing", () => {
  it("shows at once, survives a restart, and reaches the server later", async () => {
    const server = fakeServer();
    const d = make(server);
    d.apply([{ t: "entry", id: "a", set: { kind: "task", title: "Deck", status: "open" }, at: AT }]);
    expect(d.get().entries.get("a")?.title).toBe("Deck");
    expect(d.get().pending).toBe(1);

    const again = make(server);
    expect(again.get().entries.get("a")?.title).toBe("Deck");
    expect(again.get().pending).toBe(1);
    expect(await again.sync()).toBe(true);
    expect(server.entries.get("a")?.title).toBe("Deck");
    expect(again.get().pending).toBe(0);
    expect(make(server).get().pending).toBe(0);
  });
  it("keeps the edit when the server can't be reached, and says so", async () => {
    const server = fakeServer();
    const d = make(server);
    server.fail = new ApiError(0, "network");
    d.apply([{ t: "entry", id: "a", set: { kind: "task", title: "Deck" }, at: AT }]);
    expect(await d.sync()).toBe(false);
    expect(d.get()).toMatchObject({ pending: 1, sync: { state: "offline" } });
    server.fail = null;
    expect(await d.sync()).toBe(true);
    expect(d.get()).toMatchObject({ pending: 0, sync: { state: "idle" } });
  });
  it("tells a wrong token apart from no connection", async () => {
    const server = fakeServer();
    server.fail = new ApiError(401, "unauthorized");
    const d = make(server);
    await d.sync();
    expect(d.get().sync.state).toBe("denied");
  });
});

describe("syncing", () => {
  it("fetches everything the first time, then only the news", async () => {
    const server = fakeServer([row("a"), row("b"), row("c")]);
    server.pageSize = 2;
    const d = make(server);
    await d.sync();
    expect(titles(d)).toEqual(["a", "b", "c"]);
    expect(server.requests).toHaveLength(2);
    server.put(row("d"));
    await d.sync();
    expect(titles(d)).toEqual(["a", "b", "c", "d"]);
    expect(server.requests[2].cursor).toBe("3");
    expect(d.get().settings).toEqual({ tz: "Asia/Dhaka", brief_time: "08:00" });
    // A restart carries on from the same place.
    await make(server).sync();
    expect(server.requests[3].cursor).toBe("4");
  });
  it("an edit made while syncing isn't overwritten by the older copy that arrives", async () => {
    const server = fakeServer([row("a", { title: "old" })]);
    const d = make(server);
    server.during = () => d.apply([{ t: "entry", id: "a", set: { title: "new" }, at: AT }]);
    await d.sync();
    expect(d.get().entries.get("a")?.title).toBe("new");
    expect(server.entries.get("a")?.title).toBe("new");
    expect(d.get().pending).toBe(0);
  });
  it("sends large batches in parts", async () => {
    const server = fakeServer();
    const d = make(server);
    d.apply(Array.from({ length: 230 }, (_, i): Op => ({ t: "entry", id: `e${i}`, set: { kind: "task", title: `${i}` }, at: AT })));
    await d.sync();
    expect(server.entries.size).toBe(230);
    expect(Math.max(...server.requests.map((r) => r.ops.length))).toBeLessThanOrEqual(100);
  });
  it("runs one sync at a time", async () => {
    const server = fakeServer([row("a")]);
    const d = make(server);
    await Promise.all([d.sync(), d.sync(), d.sync()]);
    expect(server.requests.length).toBeLessThanOrEqual(2);
  });
});

describe("changes the server will never accept", () => {
  it("one malformed change doesn't block the others", async () => {
    const server = fakeServer();
    const d = make(server);
    d.apply(["one", "malformed", "three"].map((title, i): Op => ({ t: "entry", id: `e${i}`, set: { kind: "task", title }, at: AT })));
    expect(await d.sync()).toBe(true);
    expect([...server.entries.values()].map((e) => e.title)).toEqual(["one", "three"]);
    expect(d.get().pending).toBe(0);
    expect(titles(d)).toEqual(["one", "three"]);
  });
  it("a refused change is let go, and the phone returns to the server's copy", async () => {
    const server = fakeServer([row("a", { title: "theirs" })]);
    const d = make(server);
    await d.sync();
    server.refuse.add("a");
    d.apply([{ t: "entry", id: "a", set: { title: "mine" }, at: AT }]);
    expect(await d.sync()).toBe(true);
    expect(d.get().entries.get("a")?.title).toBe("theirs");
    // Counted, so whoever made the change can be told.
    expect([d.get().pending, d.get().refused]).toEqual([0, 1]);
  });
  it("starts over when the server no longer knows where it was", async () => {
    const server = fakeServer([row("a", { title: "theirs" })]);
    const d = make(server);
    await d.sync();
    const real = server.sync;
    server.sync = async (r) => {
      if (r.cursor) throw new ApiError(400, "invalid cursor");
      return real(r);
    };
    expect(await d.sync()).toBe(true);
    expect(server.requests[server.requests.length - 1].cursor).toBeNull();
    server.sync = async () => {
      throw new ApiError(400, "bad");
    };
    expect(await d.sync()).toBe(false);
  });
});

describe("messages", () => {
  it("a message waiting for an answer stays on the phone until it is saved with ops", () => {
    const d = make(fakeServer());
    d.saveMessage({ id: "m1", role: "user", content: "hi", created_at: AT, state: "sending" });
    expect(d.get().messages.get("m1")).toMatchObject({ state: "sending" });
    expect(d.get().pending).toBe(0);
    // The app was closed before the answer came: it is waiting, not sending.
    expect(make(fakeServer()).get().messages.get("m1")?.state).toBe("queued");
    d.apply([{ t: "message", id: "m1", role: "user", content: "hi", at: AT }]);
    expect(d.get().messages.get("m1")?.state).toBeUndefined();
    expect(d.get().pending).toBe(1);
    d.saveMessage({ id: "m2", role: "user", content: "x", created_at: AT, state: "queued" });
    d.dropMessage("m2");
    expect(make(fakeServer()).get().messages.has("m2")).toBe(false);
  });
});

describe("preferences", () => {
  it("are kept on the phone", () => {
    const d = make(fakeServer());
    expect(d.get().prefs.theme).toBe("system");
    d.setPrefs({ theme: "dark" });
    expect(make(fakeServer()).get().prefs.theme).toBe("dark");
    expect(d.get().pending).toBe(0);
  });
});
