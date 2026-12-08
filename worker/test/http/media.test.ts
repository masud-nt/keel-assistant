import { describe, it, expect } from "vitest";
import { env as testEnv } from "cloudflare:test";
import { createApp } from "../../src/http/routes";
import { newMediaKey, thumbKeyFor, ownsKey } from "../../src/media/keys";
import type { Env } from "../../src/env";
import { FakeRepo } from "./fake-repo";

const TOKEN = "test-token-123";
const auth = { Authorization: `Bearer ${TOKEN}` };
const app = createApp({
  repo: () => new FakeRepo(),
  embed: async () => [0.1],
  assistant: async () => ({ reply: "", receipt: { changes: [], summary: "" }, partial: false, steps: 1 }),
});
const env = () => ({ ...(testEnv as unknown as Env), AUTH_TOKEN: TOKEN, OWNER_ID: "me" }) as Env;
const req = (path: string, init: RequestInit = {}) => app.request(path, init, env());
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

describe("media keys", () => {
  it("newMediaKey / thumbKeyFor / ownsKey", () => {
    const k = newMediaKey("me", "image/jpeg", new Date("2026-12-08T10:00:00Z"), "abc");
    expect(k).toBe("me/2026/12/abc.jpg");
    expect(thumbKeyFor(k)).toBe("me/2026/12/abc.jpg.thumb.jpg");
    expect(ownsKey("me", k)).toBe(true);
    expect(ownsKey("me", "meow/2026/12/x.jpg")).toBe(false);
    expect(ownsKey("me", "me/../other/x.jpg")).toBe(false);
  });
});

describe("POST /upload and GET /files", () => {
  it("upload jpeg → 201, key under me/yyyy/mm/, object stored and served back", async () => {
    const res = await req("/upload", { method: "POST", headers: { ...auth, "Content-Type": "image/jpeg" }, body: jpeg });
    expect(res.status).toBe(201);
    const { key, bytes, mime } = (await res.json()) as { key: string; bytes: number; mime: string };
    expect(key).toMatch(/^me\/\d{4}\/\d{2}\/[0-9a-f-]+\.jpg$/);
    expect(bytes).toBe(jpeg.byteLength);
    expect(mime).toBe("image/jpeg");
    const got = await req(`/files/${key}`, { headers: auth });
    expect(got.status).toBe(200);
    expect(got.headers.get("Content-Type")).toBe("image/jpeg");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(jpeg);
  });

  it("upload text/plain → 415", async () => {
    const res = await req("/upload", { method: "POST", headers: { ...auth, "Content-Type": "text/plain" }, body: "hi" });
    expect(res.status).toBe(415);
  });

  it("upload over 8MB → 413", async () => {
    const big = new Uint8Array(8 * 1024 * 1024 + 1);
    const res = await req("/upload", { method: "POST", headers: { ...auth, "Content-Type": "image/jpeg" }, body: big });
    expect(res.status).toBe(413);
  });

  it("thumb_of stores <key>.thumb.jpg; foreign or missing key → 400", async () => {
    const { key } = (await (await req("/upload", { method: "POST", headers: { ...auth, "Content-Type": "image/jpeg" }, body: jpeg })).json()) as { key: string };
    const t = await req(`/upload?thumb_of=${encodeURIComponent(key)}`, { method: "POST", headers: { ...auth, "Content-Type": "image/jpeg" }, body: jpeg });
    expect(t.status).toBe(201);
    expect(((await t.json()) as { key: string }).key).toBe(`${key}.thumb.jpg`);
    const bad = await req(`/upload?thumb_of=${encodeURIComponent("other/2026/12/x.jpg")}`, { method: "POST", headers: { ...auth, "Content-Type": "image/jpeg" }, body: jpeg });
    expect(bad.status).toBe(400);
    const missing = await req(`/upload?thumb_of=${encodeURIComponent("me/2026/12/nope.jpg")}`, { method: "POST", headers: { ...auth, "Content-Type": "image/jpeg" }, body: jpeg });
    expect(missing.status).toBe(400);
  });

  it("GET /files of another owner's prefix → 404; without token → 401", async () => {
    expect((await req("/files/other/2026/12/x.jpg", { headers: auth })).status).toBe(404);
    expect((await req("/files/me/2026/12/x.jpg")).status).toBe(401);
  });
});
