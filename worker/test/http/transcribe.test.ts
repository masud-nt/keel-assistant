import { describe, it, expect } from "vitest";
import { createApp } from "../../src/http/routes";
import { TranscribeError } from "../../src/ai/transcribe";
import type { Env } from "../../src/env";
import { FakeRepo } from "./fake-repo";

const TOKEN = "test-token-123";
let result: string | Error = "hi";
const app = createApp({
  repo: () => new FakeRepo(),
  embed: async () => [0.1],
  assistant: async () => ({ reply: "", receipt: { changes: [], summary: "" }, partial: false, steps: 1 }),
  transcribe: async () => {
    if (result instanceof Error) throw result;
    return result;
  },
});
const post = (mime: string, body: BodyInit) =>
  app.request("/transcribe", { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": mime }, body }, {
    AUTH_TOKEN: TOKEN,
    OWNER_ID: "me",
  } as unknown as Env);

describe("POST /transcribe", () => {
  it("audio/m4a → {text}", async () => {
    result = "call the supplier tomorrow";
    const res = await post("audio/m4a", new Uint8Array([1, 2, 3]));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "call the supplier tomorrow" });
  });

  it("image/png → 415", async () => {
    expect((await post("image/png", new Uint8Array([1]))).status).toBe(415);
  });

  it("empty transcription → 422 no_speech", async () => {
    result = new TranscribeError();
    const res = await post("audio/mp4", new Uint8Array([1]));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "no_speech" });
  });
});
