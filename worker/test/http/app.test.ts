import { describe, it, expect, beforeEach } from "vitest";
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { createEventReader, type AssistantContext, type Op, type StreamEvent } from "@pa/shared";
import { createApp, type Deps } from "../../src/http/app";
import type { CallModel } from "../../src/engine/run";
import type { Env } from "../../src/env";
import { memoryStore } from "../helpers/memory-store";

const testEnv = env as unknown as Env;
const TOKEN = "test-token";
const auth = { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" };
const context: AssistantContext = { now: "2026-12-30T11:00:00+06:00", tz: "Asia/Dhaka", items: [{ id: "aaa", group: "today", kind: "task", title: "Deck" }], projects: [], about: [], turns: [] };
const at = "2026-12-30T05:00:00.000Z";

let db: ReturnType<typeof memoryStore>;
let calls: Array<{ model: string; user: string; images: string[]; params?: unknown }>;
let output: string | Error;
let embedded: string[][];
let embedDelay: number;
beforeEach(() => {
  db = memoryStore();
  calls = [];
  output = '{"do":"done","ref":1}\nNice.';
  embedded = [];
  embedDelay = 0;
});

const deps: Deps = {
  store: () => db.store,
  embed: async (_env, texts) => {
    embedded.push(texts);
    if (embedDelay) await new Promise((r) => setTimeout(r, embedDelay));
    return texts.map(() => [0.1]);
  },
  transcribe: async () => "hello",
  migrate: async () => {},
  call: (_env, params): CallModel =>
    async function* (model, prompt) {
      calls.push({ model, user: prompt.user, images: prompt.images, params });
      if (output instanceof Error) throw output;
      yield { text: output };
    },
};

async function req(path: string, init: RequestInit = {}, extra: Partial<Env> = {}) {
  const ctx = createExecutionContext();
  const res = await createApp(deps).request(path, init, { ...testEnv, AUTH_TOKEN: TOKEN, OWNER_ID: "me", ASSISTANT_MODELS: "m1,m2", VISION_MODEL: "v1", ...extra } as unknown as Env, ctx);
  return { res, settle: () => waitOnExecutionContext(ctx) };
}
const post = (path: string, body: unknown, extra?: Partial<Env>, headers: object = {}) => req(path, { method: "POST", headers: { ...auth, ...headers }, body: JSON.stringify(body) }, extra);
async function events(res: Response): Promise<StreamEvent[]> {
  const out: StreamEvent[] = [];
  const reader = createEventReader((e) => out.push(e));
  reader.push(await res.text());
  reader.end();
  return out;
}

describe("access", () => {
  it("only /health is open", async () => {
    expect((await req("/health")).res.status).toBe(200);
    for (const [path, method] of [["/sync", "POST"], ["/chat", "POST"], ["/search", "POST"], ["/files/me/x", "GET"], ["/admin/migrate", "POST"]]) {
      expect((await req(path, { method })).res.status, path).toBe(401);
      expect((await req(path, { method, headers: { Authorization: "Bearer wrong" } })).res.status, path).toBe(401);
    }
  });
});

describe("POST /chat", () => {
  it("streams actions, words and an end", async () => {
    const { res } = await post("/chat", { mode: "chat", text: "deck is done", context });
    expect(res.headers.get("Content-Type")).toContain("text/event-stream");
    expect(res.headers.get("Cache-Control")).toContain("no-transform");
    expect(await events(res)).toMatchObject([{ e: "action", action: { do: "done", id: "aaa" } }, { e: "text", d: "Nice." }, { e: "done", model: "m1" }]);
  });
  it("tells the phone when the allowance is used up", async () => {
    output = new Error("4006: daily free allocation");
    expect(await events((await post("/chat", { mode: "chat", text: "x", context })).res)).toEqual([{ e: "error", code: "quota" }]);
    expect(calls.map((c) => c.model)).toEqual(["m1", "m2"]);
  });
  it("looks for memories by meaning only when asked something", async () => {
    db.save("me", { t: "entry", id: "zzz", set: { kind: "person", title: "Rafi" }, at });
    await db.store.setEmbeddings("me", [{ id: "zzz", embedding: [1] }]);
    await events((await post("/chat", { mode: "chat", text: "who runs shipping?", context })).res);
    expect(calls[0].user).toContain("person: Rafi");
    await events((await post("/chat", { mode: "chat", text: "deck is done", context })).res);
    expect(calls[1].user).not.toContain("Rafi");
  });
  it("answers without them when they take too long", async () => {
    embedDelay = 5000;
    const t = Date.now();
    await events((await post("/chat", { mode: "chat", text: "who runs shipping?", context })).res);
    expect(Date.now() - t).toBeLessThan(2000);
    expect(calls).toHaveLength(1);
  });
  it("gives photos to a model that can see", async () => {
    await testEnv.MEDIA.put("me/2026/12/a.jpg", new Uint8Array([1, 2, 3]));
    await events((await post("/chat", { mode: "chat", text: "", context, photos: [{ key: "me/2026/12/a.jpg", mime: "image/jpeg" }] })).res);
    expect(calls[0]).toMatchObject({ model: "v1", images: ["data:image/jpeg;base64,AQID"] });
  });
  it("refuses other people's photos, empty messages and nonsense", async () => {
    expect((await post("/chat", { mode: "chat", text: "", context, photos: [{ key: "you/2026/12/a.jpg", mime: "image/jpeg" }] })).res.status).toBe(400);
    expect((await post("/chat", { mode: "chat", text: "  ", context })).res.status).toBe(400);
    expect((await post("/chat", { mode: "dance", text: "x", context })).res.status).toBe(400);
    expect((await req("/chat", { method: "POST", headers: auth, body: "{" })).res.status).toBe(400);
  });
  it("refuses more than the phone ever sends, because everyone pays for it", async () => {
    const huge = { ...context, items: Array.from({ length: 100 }, (_, i) => ({ id: `e${i}`, group: "related", kind: "note", title: "n", note: "x".repeat(1000) })) };
    expect((await post("/chat", { mode: "chat", text: "hi", context: huge })).res.status).toBe(400);
    const speech = (size: number) => req("/transcribe", { method: "POST", headers: { ...auth, "Content-Type": "audio/mp4" }, body: new Uint8Array(size) });
    expect((await speech(5_000_000)).res.status).toBe(200);
    expect((await speech(7_000_000)).res.status).toBe(413);
  });
  it("other jobs need no text", async () => {
    output = "A calm day.";
    expect(await events((await post("/chat", { mode: "brief", text: "", context })).res)).toMatchObject([{ e: "text", d: "A calm day." }, { e: "done" }]);
  });
  it("lets the evals choose a model only in development", async () => {
    const headers = { "X-Model": "@cf/x/y", "X-Params": '{"temperature":0}' };
    await events((await post("/chat", { mode: "chat", text: "a", context }, {}, headers)).res);
    await events((await post("/chat", { mode: "chat", text: "a", context }, { ALLOW_DEV_OVERRIDES: "1" }, headers)).res);
    expect(calls.map((c) => [c.model, c.params])).toEqual([["m1", undefined], ["@cf/x/y", { temperature: 0 }]]);
  });
});

describe("POST /sync", () => {
  const task: Op = { t: "entry", id: "abcdefghij0123456789", set: { kind: "task", title: "x", due_at: "2026-12-31T17:00:00+06:00", priority: null }, at };
  it("saves changes, returns the news, and fills in embeddings afterwards", async () => {
    const { res, settle } = await post("/sync", { cursor: null, ops: [task] });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ entries: [{ id: task.id, title: "x" }], settings: { tz: "UTC" }, cursor: "c1", more: false, rejected: [] });
    await settle();
    expect(embedded).toEqual([["task: x"]]);
    expect(db.entries.get(task.id)!.embedding).toEqual([0.1]);
  });
  it("a plain pull does no extra work", async () => {
    const { res, settle } = await post("/sync", { cursor: null, ops: [] });
    expect(res.status).toBe(200);
    await settle();
    expect(embedded).toEqual([]);
  });
  it("lets someone turn the morning brief off", async () => {
    const off: Op = { t: "settings", set: { brief_time: "" }, at };
    const { res } = await post("/sync", { cursor: null, ops: [off] });
    expect([res.status, ((await res.json()) as { settings: object }).settings]).toEqual([200, expect.objectContaining({ brief_time: "" })]);
  });
  it("refuses malformed changes", async () => {
    for (const ops of [[{ t: "bomb" }], [{ ...task, id: "UPPER" }], [{ ...task, set: { due_at: "tomorrow" } }], [{ t: "settings", set: { tz: "Mars/Base" }, at }], Array(201).fill(task)]) {
      expect((await post("/sync", { cursor: null, ops })).res.status).toBe(400);
    }
    expect(db.entries.size).toBe(0);
  });
});

describe("the rest", () => {
  it("POST /search finds by meaning", async () => {
    db.save("me", { t: "entry", id: "zzz", set: { kind: "note", title: "n" }, at });
    await db.store.setEmbeddings("me", [{ id: "zzz", embedding: [1] }]);
    expect(await (await post("/search", { query: "shipping" })).res.json()).toMatchObject([{ id: "zzz", score: 0.9 }]);
    expect((await post("/search", { query: "" })).res.status).toBe(400);
  });
  it("stores a photo and serves it back only to its owner", async () => {
    const { res } = await req("/upload", { method: "POST", headers: { ...auth, "Content-Type": "image/jpeg" }, body: new Uint8Array([9, 9]) });
    expect(res.status).toBe(201);
    const { key } = (await res.json()) as { key: string };
    expect(key).toMatch(/^me\/\d{4}\/\d{2}\/[0-9a-f-]+\.jpg$/);
    const file = (await req(`/files/${key}`, { headers: auth })).res;
    expect([file.status, file.headers.get("Content-Type"), (await file.arrayBuffer()).byteLength]).toEqual([200, "image/jpeg", 2]);
    expect((await req(`/files/you/2026/12/x.jpg`, { headers: auth })).res.status).toBe(404);
    expect((await req("/upload", { method: "POST", headers: { ...auth, "Content-Type": "text/html" }, body: "x" })).res.status).toBe(415);
  });
  it("turns speech into text", async () => {
    const { res } = await req("/transcribe", { method: "POST", headers: { ...auth, "Content-Type": "audio/mp4" }, body: new Uint8Array([1]) });
    expect(await res.json()).toEqual({ text: "hello" });
  });
  it("hides internal errors", async () => {
    db.store.sync = async () => {
      throw new Error("password=hunter2");
    };
    const { res } = await post("/sync", { cursor: null, ops: [] });
    expect([res.status, await res.json()]).toEqual([500, { error: "internal_error" }]);
  });
});

describe("POST /admin/migrate", () => {
  it("makes every embedding again only when asked", async () => {
    for (let i = 0; i < 40; i++) db.save("me", { t: "entry", id: `e${i}`, set: { kind: "note", title: `n${i}` }, at });
    await db.store.setEmbeddings("me", Array.from({ length: 40 }, (_, i) => ({ id: `e${i}`, embedding: [9] })));
    const migrate = async (path: string) => {
      const r = await req(path, { method: "POST", headers: auth });
      await r.settle();
      return r.res.status;
    };
    expect(await migrate("/admin/migrate")).toBe(200);
    expect(embedded).toEqual([]);
    expect(await migrate("/admin/migrate?reembed=1")).toBe(200);
    expect(embedded.flat()).toHaveLength(40);
    expect(await db.store.unembedded("me", 100)).toEqual([]);
  });
});

describe("/tool", () => {
  it("hands over a tool, answers its questions, and says when nothing came of it", async () => {
    output = "```html\n<p id=\"a\"></p><script>1</script>\n```";
    const made = await post("/tool", { ask: "split a bill" });
    expect([made.res.status, await made.res.json()]).toEqual([200, { html: '<p id="a"></p><script>1</script>', model: "m1" }]);
    output = "Paris.";
    expect(await (await post("/tool", { question: "capital of France?" })).res.json()).toEqual({ text: "Paris." });
    expect((await post("/tool", { ask: "x" })).res.status).toBe(422);
    output = new Error("4006: daily free allocation of neurons");
    expect((await post("/tool", { ask: "x" })).res.status).toBe(429);
    expect((await post("/tool", {})).res.status).toBe(400);
    expect((await req("/tool", { method: "POST", body: "{}" })).res.status).toBe(401);
  });
});
