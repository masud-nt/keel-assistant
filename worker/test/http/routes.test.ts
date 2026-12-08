import { describe, it, expect, beforeEach } from "vitest";
import { createApp } from "../../src/http/routes";
import type { Env } from "../../src/env";
import { FakeRepo } from "./fake-repo";

const TOKEN = "test-token-123";
const env = { AUTH_TOKEN: TOKEN, OWNER_ID: "me" } as unknown as Env;
const auth = { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" };

let repo: FakeRepo;
let embedCalls: string[];
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  repo = new FakeRepo();
  embedCalls = [];
  app = createApp({
    repo: () => repo,
    embed: async (_env, text) => {
      embedCalls.push(text);
      return [0.1, 0.2];
    },
  });
});

const req = (path: string, init: RequestInit = {}) => app.request(path, init, env);

describe("routes", () => {
  it("health is public", async () => {
    const res = await req("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("missing or wrong token → 401 JSON", async () => {
    for (const headers of [{}, { Authorization: "Bearer nope" }, { Authorization: TOKEN }]) {
      const res = await req("/sync", { headers });
      expect(res.status).toBe(401);
      expect(await res.json()).toHaveProperty("error");
    }
  });

  it("POST /entries invalid body → 400 JSON, no 500", async () => {
    for (const body of ["not json", JSON.stringify({ kind: "task" }), JSON.stringify({ kind: "t", title: "x", status: "closed" })]) {
      const res = await req("/entries", { method: "POST", headers: auth, body });
      expect(res.status).toBe(400);
      expect(await res.json()).toHaveProperty("error");
    }
  });

  it("POST /entries creates with owner=OWNER_ID and calls embed once", async () => {
    const res = await req("/entries", { method: "POST", headers: auth, body: JSON.stringify({ kind: "task", title: "Ship" }) });
    expect(res.status).toBe(201);
    const e = (await res.json()) as { id: string; owner: string };
    expect(e.owner).toBe("me");
    expect(embedCalls).toHaveLength(1);
    expect(embedCalls[0]).toContain("task: Ship");
    expect(repo.entries.get(e.id)!.embedding).toEqual([0.1, 0.2]);
  });

  it("PATCH title re-embeds, PATCH status does not", async () => {
    const created = (await (
      await req("/entries", { method: "POST", headers: auth, body: JSON.stringify({ kind: "task", title: "a" }) })
    ).json()) as { id: string };
    embedCalls = [];
    const r1 = await req(`/entries/${created.id}`, { method: "PATCH", headers: auth, body: JSON.stringify({ status: "done" }) });
    expect(r1.status).toBe(200);
    expect(embedCalls).toHaveLength(0);
    const r2 = await req(`/entries/${created.id}`, { method: "PATCH", headers: auth, body: JSON.stringify({ title: "b" }) });
    expect(r2.status).toBe(200);
    expect(embedCalls).toHaveLength(1);
    expect(embedCalls[0]).toContain("task: b");
  });

  it("PATCH and DELETE of unknown id → 404 JSON", async () => {
    const p = await req("/entries/nope", { method: "PATCH", headers: auth, body: JSON.stringify({ status: "done" }) });
    expect(p.status).toBe(404);
    const d = await req("/entries/nope", { method: "DELETE", headers: auth });
    expect(d.status).toBe(404);
  });

  it("GET /sync with garbage cursor → 400", async () => {
    expect((await req("/sync?cursor=%%%garbage", { headers: auth })).status).toBe(400);
    expect((await req("/sync?limit=0", { headers: auth })).status).toBe(400);
  });

  it("GET /sync round-trips a cursor", async () => {
    const cursor = { ts: "2026-12-08T10:00:00.123456789Z", id: "entry:abc" };
    const enc = btoa(JSON.stringify(cursor)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const res = await req(`/sync?cursor=${enc}&limit=50`, { headers: auth });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ entries: [], links: [], next: enc, hasMore: false });
  });

  it("recall k=50 → 400", async () => {
    const res = await req("/recall", { method: "POST", headers: auth, body: JSON.stringify({ query: "x", k: 50 }) });
    expect(res.status).toBe(400);
  });

  it("recall embeds the query", async () => {
    const res = await req("/recall", { method: "POST", headers: auth, body: JSON.stringify({ query: "pricing for D" }) });
    expect(res.status).toBe(200);
    expect(embedCalls).toEqual(["pricing for D"]);
  });
});

describe("routes review fixes", () => {
  const enc = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  it("well-formed cursor with a bad timestamp → 400", async () => {
    const res = await req(`/sync?cursor=${enc({ ts: "abc", id: "x" })}`, { headers: auth });
    expect(res.status).toBe(400);
  });

  it("PATCH attrs embeds the new attrs, not the old ones", async () => {
    const created = (await (
      await req("/entries", { method: "POST", headers: auth, body: JSON.stringify({ kind: "idea", title: "a", attrs: { old: 1 } }) })
    ).json()) as { id: string };
    embedCalls = [];
    await req(`/entries/${created.id}`, { method: "PATCH", headers: auth, body: JSON.stringify({ attrs: { fresh: 2 } }) });
    expect(embedCalls[0]).toContain('"fresh":2');
    expect(embedCalls[0]).not.toContain('"old"');
  });

  it("PATCH due_at:null is accepted", async () => {
    const created = (await (
      await req("/entries", { method: "POST", headers: auth, body: JSON.stringify({ kind: "task", title: "a", due_at: "2026-12-20T10:00:00Z" }) })
    ).json()) as { id: string };
    const res = await req(`/entries/${created.id}`, { method: "PATCH", headers: auth, body: JSON.stringify({ due_at: null }) });
    expect(res.status).toBe(200);
  });
});
