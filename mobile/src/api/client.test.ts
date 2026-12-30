import type { StreamEvent } from "@pa/shared";
import { createApi } from "./client";
import { ApiError } from "./http";

const cfg = { baseUrl: "https://x.dev/", token: "tok" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
/** A response whose body arrives in the given pieces. */
const streamed = (...pieces: string[]) => ({ ok: true, status: 200, body: { getReader: () => ({ read: async () => (pieces.length ? { done: false, value: new TextEncoder().encode(pieces.shift()) } : { done: true }), cancel: async () => {} }) } }) as unknown as Response;

describe("chat", () => {
  it("hands over events as they arrive, wherever the pieces are cut", async () => {
    const sent: Array<[string, RequestInit]> = [];
    const api = createApi(cfg, async (url, init) => (sent.push([url, init]), streamed(": hello\n\nda", 'ta: {"e":"text","d":"Hé"}\n\ndata: {"e":"do', 'ne","model":"m"}\n\n')));
    const events: StreamEvent[] = [];
    await api.chat({ mode: "chat", text: "hi", context: {} as never }, (e) => events.push(e));
    expect(events).toEqual([{ e: "text", d: "Hé" }, { e: "done", model: "m" }]);
    expect(sent[0][0]).toBe("https://x.dev/chat");
    expect((sent[0][1].headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });
  it("an answer that stops halfway is an error, not an answer", async () => {
    const api = createApi(cfg, async () => streamed('data: {"e":"text","d":"Hal"}\n\n'));
    await expect(api.chat({ mode: "chat", text: "", context: {} as never }, () => {})).rejects.toMatchObject({ status: 0 });
  });
});

describe("everything else", () => {
  it("returns data, and typed errors", async () => {
    expect(await createApi(cfg, async () => json({ cursor: "1" })).sync({ cursor: null, ops: [] })).toEqual({ cursor: "1" });
    await expect(createApi(cfg, async () => json({ error: "bad op" }, 400)).sync({ cursor: null, ops: [] })).rejects.toMatchObject({ status: 400, code: "bad op" });
    await expect(createApi(cfg, async () => { throw new TypeError("Network request failed"); }).sync({ cursor: null, ops: [] })).rejects.toEqual(new ApiError(0, "network"));
  });
  it("gives up on a server that never answers", async () => {
    jest.useFakeTimers();
    const api = createApi(cfg, (_u, init) => new Promise((_r, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted")))));
    const wait = expect(api.sync({ cursor: null, ops: [] })).rejects.toMatchObject({ status: 0 });
    await jest.advanceTimersByTimeAsync(40_000);
    await wait;
    jest.useRealTimers();
  });
});
