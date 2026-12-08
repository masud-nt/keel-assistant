import { describe, it, expect, beforeEach } from "vitest";
import { createApp, type AssistantCall } from "../../src/http/routes";
import { ModelUnavailableError } from "../../src/assistant/run";
import type { Env } from "../../src/env";
import { FakeRepo } from "./fake-repo";

const TOKEN = "test-token-123";
const auth = { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" };
let repo: FakeRepo;
let calls: AssistantCall[];
let behavior: "ok" | "unavailable";

function makeApp() {
  return createApp({
    repo: () => repo,
    embed: async () => [0.1],
    assistant: async (_env, args) => {
      calls.push(args);
      if (behavior === "unavailable") throw new ModelUnavailableError("quota");
      return { reply: "Saved.", receipt: { changes: [{ op: "created", entry_id: "e1", kind: "task", title: "t" }], summary: "Saved: 1 task" }, partial: false, steps: 2 };
    },
  });
}

beforeEach(() => {
  repo = new FakeRepo();
  calls = [];
  behavior = "ok";
});

const req = (path: string, init: RequestInit = {}, extraEnv: Partial<Env> = {}) =>
  makeApp().request(path, init, { AUTH_TOKEN: TOKEN, OWNER_ID: "me", ...extraEnv } as unknown as Env);

describe("/chat", () => {
  it("stores user+assistant messages and returns reply+receipt", async () => {
    const res = await req("/chat", { method: "POST", headers: auth, body: JSON.stringify({ text: "ship beta by friday" }) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { message_id: string; reply: string; receipt: { summary: string }; partial: boolean };
    expect(body.reply).toBe("Saved.");
    expect(body.receipt.summary).toBe("Saved: 1 task");
    expect(repo.messages.map((m) => [m.role, m.content, m.processed])).toEqual([
      ["user", "ship beta by friday", true],
      ["assistant", "Saved.", true],
    ]);
    expect(repo.messages[1].receipt?.summary).toBe("Saved: 1 task");
    expect(calls[0]).toMatchObject({ owner: "me", messageId: body.message_id, userText: "ship beta by friday", tz: "UTC" });
    expect(calls[0].history).toEqual([]);
  });

  it("ModelUnavailableError → 202 queued, user message processed=false", async () => {
    behavior = "unavailable";
    const res = await req("/chat", { method: "POST", headers: auth, body: JSON.stringify({ text: "x" }) });
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ queued: true });
    expect(repo.messages.map((m) => [m.role, m.processed])).toEqual([["user", false]]);
  });

  it("empty text → 400", async () => {
    const res = await req("/chat", { method: "POST", headers: auth, body: JSON.stringify({ text: "" }) });
    expect(res.status).toBe(400);
  });

  it("X-Owner/X-Model/X-Now ignored unless ALLOW_DEV_OVERRIDES=1", async () => {
    const headers = { ...auth, "X-Owner": "eval-1", "X-Model": "@cf/x/y", "X-Now": "2026-12-08T17:30:00Z" };
    await req("/chat", { method: "POST", headers, body: JSON.stringify({ text: "a" }) });
    expect(calls[0]).toMatchObject({ owner: "me", modelOverride: undefined });
    await req("/chat", { method: "POST", headers, body: JSON.stringify({ text: "b" }) }, { ALLOW_DEV_OVERRIDES: "1" });
    expect(calls[1]).toMatchObject({ owner: "eval-1", modelOverride: "@cf/x/y" });
    expect(calls[1].now.toISOString()).toBe("2026-12-08T17:30:00.000Z");
  });
});

describe("/settings and /messages", () => {
  it('PUT /settings tz "Mars/Base" → 400; "Asia/Dhaka" → 200 and used by /chat', async () => {
    expect((await req("/settings", { method: "PUT", headers: auth, body: JSON.stringify({ tz: "Mars/Base" }) })).status).toBe(400);
    const ok = await req("/settings", { method: "PUT", headers: auth, body: JSON.stringify({ tz: "Asia/Dhaka", review_time: "21:00" }) });
    expect(ok.status).toBe(200);
    expect(await (await req("/settings", { headers: auth })).json()).toEqual({ tz: "Asia/Dhaka", review_time: "21:00" });
    await req("/chat", { method: "POST", headers: auth, body: JSON.stringify({ text: "x" }) });
    expect(calls[0].tz).toBe("Asia/Dhaka");
  });

  it("PUT /settings bad time → 400", async () => {
    expect((await req("/settings", { method: "PUT", headers: auth, body: JSON.stringify({ brief_time: "8am" }) })).status).toBe(400);
  });

  it("GET /messages returns oldest→newest, limit validated", async () => {
    await req("/chat", { method: "POST", headers: auth, body: JSON.stringify({ text: "hello" }) });
    const msgs = (await (await req("/messages?limit=10", { headers: auth })).json()) as Array<{ content: string }>;
    expect(msgs.map((m) => m.content)).toEqual(["hello", "Saved."]);
    expect((await req("/messages?limit=500", { headers: auth })).status).toBe(400);
  });

  it("POST /undo without message_id → 400", async () => {
    expect((await req("/undo", { method: "POST", headers: auth, body: JSON.stringify({}) })).status).toBe(400);
  });
});

describe("dev owner override on memory routes", () => {
  it("POST /entries and GET /sync use X-Owner when ALLOW_DEV_OVERRIDES=1", async () => {
    const headers = { ...auth, "X-Owner": "eval-9" };
    const res = await req("/entries", { method: "POST", headers, body: JSON.stringify({ kind: "task", title: "t" }) }, { ALLOW_DEV_OVERRIDES: "1" });
    expect(((await res.json()) as { owner: string }).owner).toBe("eval-9");
    const res2 = await req("/entries", { method: "POST", headers, body: JSON.stringify({ kind: "task", title: "t" }) });
    expect(((await res2.json()) as { owner: string }).owner).toBe("me");
  });
});

describe("/chat review fixes", () => {
  it("user message is marked processed even if storing the assistant reply fails", async () => {
    const orig = repo.addMessage.bind(repo);
    repo.addMessage = async (o, m) => {
      if (m.role === "assistant") throw new Error("db hiccup");
      return orig(o, m);
    };
    const res = await req("/chat", { method: "POST", headers: auth, body: JSON.stringify({ text: "x" }) });
    expect(res.status).toBe(500);
    expect(repo.messages[0]).toMatchObject({ role: "user", processed: true });
    expect(repo.messages[0].receipt?.summary).toBe("Saved: 1 task");
  });

  it("queued (unprocessed) user messages are not sent to the model as history", async () => {
    behavior = "unavailable";
    await req("/chat", { method: "POST", headers: auth, body: JSON.stringify({ text: "queued one" }) });
    behavior = "ok";
    await req("/chat", { method: "POST", headers: auth, body: JSON.stringify({ text: "next" }) });
    expect(calls[1].history.map((m) => m.content)).toEqual([]);
  });
});

describe("GET /entries/:id and /today routes", () => {
  it("GET /entries/unknown → 404; existing → detail", async () => {
    expect((await req("/entries/nope", { headers: auth })).status).toBe(404);
    const e = await repo.createEntry("me", { kind: "task", title: "t" });
    const d = (await (await req(`/entries/${e.id}`, { headers: auth })).json()) as { entry: { title: string }; links: unknown[]; images: unknown[] };
    expect(d).toMatchObject({ entry: { title: "t" }, links: [], images: [] });
  });

  it("GET /today uses settings tz", async () => {
    await repo.putSettings("me", { tz: "Asia/Dhaka" });
    const t = (await (await req("/today", { headers: auth })).json()) as { date: string };
    expect(t.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
