import { describe, it, expect, beforeEach } from "vitest";
import { env as testEnv } from "cloudflare:test";
import { createApp, type AssistantCall } from "../../src/http/routes";
import type { Env } from "../../src/env";
import { FakeRepo } from "./fake-repo";

const TOKEN = "test-token-123";
const auth = { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" };
let repo: FakeRepo;
let calls: AssistantCall[];
const app = createApp({
  repo: () => repo,
  embed: async () => [0.1],
  assistant: async (_e, a) => {
    calls.push(a);
    return { reply: "ok", receipt: { changes: [...(a.preChanges ?? [])], summary: "x" }, partial: false, steps: 1 };
  },
});
const env = () => ({ ...(testEnv as unknown as Env), AUTH_TOKEN: TOKEN, OWNER_ID: "me" }) as Env;
const req = (path: string, init: RequestInit = {}) => app.request(path, init, env());
const put = (key: string) => (testEnv as unknown as Env).MEDIA.put(key, new Uint8Array([1, 2, 3]), { httpMetadata: { contentType: "image/jpeg" } });
const chat = (body: unknown) => req("/chat", { method: "POST", headers: auth, body: JSON.stringify(body) });

beforeEach(() => {
  repo = new FakeRepo();
  calls = [];
});

describe("/chat attachments", () => {
  it('attachments only (text "") → image entries created, assistant gets them, receipt includes created image', async () => {
    await put("me/2026/12/a.jpg");
    await put("me/2026/12/a.jpg.thumb.jpg");
    const res = await chat({ text: "", attachments: [{ key: "me/2026/12/a.jpg", thumb_key: "me/2026/12/a.jpg.thumb.jpg", mime: "image/jpeg", width: 2048, height: 1536, bytes: 3 }] });
    expect(res.status).toBe(200);
    const images = [...repo.entries.values()].filter((e) => e.kind === "image");
    expect(images).toHaveLength(1);
    expect(images[0].title).toBe("Photo");
    expect(images[0].attrs).toMatchObject({ file: { key: "me/2026/12/a.jpg", thumb_key: "me/2026/12/a.jpg.thumb.jpg", mime: "image/jpeg", width: 2048 } });
    expect(calls[0].attachments).toEqual([{ id: images[0].id, title: "Photo" }]);
    expect(calls[0].preChanges).toEqual([{ op: "created", entry_id: images[0].id, kind: "image", title: "Photo" }]);
  });

  it("image title is the first 60 chars of the text", async () => {
    await put("me/2026/12/b.jpg");
    await chat({ text: "Sketch of the checkout page for store C, version two with the new layout", attachments: [{ key: "me/2026/12/b.jpg", mime: "image/jpeg" }] });
    const img = [...repo.entries.values()].find((e) => e.kind === "image")!;
    expect(img.title).toBe("Sketch of the checkout page for store C, version two with th");
  });

  it("foreign key → 400, nothing created", async () => {
    const res = await chat({ text: "x", attachments: [{ key: "other/2026/12/a.jpg", mime: "image/jpeg" }] });
    expect(res.status).toBe(400);
    expect(repo.entries.size).toBe(0);
    expect(repo.messages).toHaveLength(0);
  });

  it("key missing in R2 → 400", async () => {
    expect((await chat({ text: "x", attachments: [{ key: "me/2026/12/missing.jpg", mime: "image/jpeg" }] })).status).toBe(400);
  });

  it("11 attachments → 400", async () => {
    const a = Array.from({ length: 11 }, (_, i) => ({ key: `me/2026/12/${i}.jpg`, mime: "image/jpeg" }));
    expect((await chat({ text: "x", attachments: a })).status).toBe(400);
  });

  it("text and attachments both empty → 400", async () => {
    expect((await chat({ text: "", attachments: [] })).status).toBe(400);
    expect((await chat({ text: "   " })).status).toBe(400);
  });
});

describe("/chat attachment creation failure", () => {
  it("soft-deletes images already created when creating a later one fails", async () => {
    await put("me/2026/12/c1.jpg");
    await put("me/2026/12/c2.jpg");
    let n = 0;
    const flaky = createApp({
      repo: () => repo,
      embed: async () => {
        if (++n === 2) throw new Error("AI hiccup");
        return [0.1];
      },
      assistant: async () => ({ reply: "", receipt: { changes: [], summary: "" }, partial: false, steps: 1 }),
    });
    const res = await flaky.request(
      "/chat",
      { method: "POST", headers: auth, body: JSON.stringify({ text: "two photos", attachments: [{ key: "me/2026/12/c1.jpg", mime: "image/jpeg" }, { key: "me/2026/12/c2.jpg", mime: "image/jpeg" }] }) },
      env(),
    );
    expect(res.status).toBe(500);
    const live = [...repo.entries.values()].filter((e) => e.kind === "image" && !e.deleted_at);
    expect(live).toEqual([]);
  });
});
