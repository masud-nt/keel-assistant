import { describe, it, expect, beforeEach } from "vitest";
import { createExecutionContext, env as testEnv } from "cloudflare:test";
import { createApp, type Deps } from "../../src/http/app";
import { v1 } from "../../src/http/v1";
import type { Env } from "../../src/env";
import { memoryStore } from "../helpers/memory-store";

const auth = { Authorization: "Bearer t", "Content-Type": "application/json" };
let db: ReturnType<typeof memoryStore>;
let output = "";
beforeEach(() => {
  db = memoryStore();
});
const deps: Deps = {
  store: () => db.store,
  embed: async (_e, t) => t.map(() => [0.1]),
  transcribe: async () => "",
  migrate: async () => {},
  call: () =>
    async function* () {
      if (output === "down") throw new Error("down");
      yield { text: output };
    },
};
const send = (method: string, path: string, body?: unknown) =>
  createApp(deps, v1(deps)).request(path, { method, headers: auth, ...(body ? { body: JSON.stringify(body) } : {}) }, { ...testEnv, AUTH_TOKEN: "t", OWNER_ID: "me", ASSISTANT_MODELS: "m1", VISION_MODEL: "v1" } as unknown as Env, createExecutionContext());

describe("the first app keeps working", () => {
  it("chats, lists the result under today, and undoes it", async () => {
    const today = new Date().toISOString().slice(0, 10);
    output = `{"do":"add","kind":"task","title":"Deck","project":"B","day":"${today}"}`;
    const chat = (await (await send("POST", "/chat", { text: "deck today for B" })).json()) as { message_id: string; reply: string; receipt: { summary: string } };
    expect(chat.reply).toBe("Saved a task to B.");
    expect(((await (await send("GET", "/today")).json()) as { today: Array<{ id: string }> }).today).toMatchObject([{ title: "Deck" }]);
    expect(((await (await send("GET", "/messages")).json()) as Array<{ role: string }>).map((m) => m.role)).toEqual(["user", "assistant"]);
    const id = [...db.entries.values()].find((e) => e.kind === "task")!.id;
    expect(await (await send("GET", `/entries/${id}`)).json()).toMatchObject({ entry: { title: "Deck" }, links: [{ relation: "part_of", direction: "out", other: { title: "B" } }] });
    expect((await (await send("PATCH", `/entries/${id}`, { status: "done" })).json()) as object).toMatchObject({ status: "done" });
    expect(((await (await send("POST", "/undo", { message_id: chat.message_id })).json()) as { reverted: number }).reverted).toBeGreaterThan(0);
    expect(db.entries.get(id)!.deleted_at).toBeTruthy();
  });
  it("queues when no model answers", async () => {
    output = "down";
    expect((await send("POST", "/chat", { text: "x" })).status).toBe(202);
  });
  it("reads and saves settings", async () => {
    expect(await (await send("PUT", "/settings", { tz: "Asia/Dhaka" })).json()).toEqual({ tz: "Asia/Dhaka" });
    expect((await send("PUT", "/settings", { tz: "Nowhere" })).status).toBe(400);
  });
});
