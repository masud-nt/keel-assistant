import { createEventReader, type ChatRequest, type StreamEvent, type SyncRequest, type SyncResponse } from "@pa/shared";
import { ApiError, patiently, refuse, type FetchLike } from "./http";

export type ApiConfig = { baseUrl: string; token: string };

/** A photo in storage, as it is kept on its entry. */
export type StoredPhoto = { key: string; thumb_key?: string; mime: string; width?: number; height?: number };

const TIMEOUT = 30_000;
const LONG_TIMEOUT = 90_000;
/** Below this, two texts merely share a language. */
const NEAR = 0.35;

export function createApi(cfg: ApiConfig, fetchImpl: FetchLike) {
  const base = cfg.baseUrl.replace(/\/+$/, "");
  const auth = { Authorization: `Bearer ${cfg.token}` };

  const post = <T>(path: string, body: BodyInit, contentType: string, ms = TIMEOUT) =>
    patiently(ms, undefined, async (signal) => {
      const res = await fetchImpl(base + path, { method: "POST", headers: { ...auth, "Content-Type": contentType }, body, signal });
      return res.ok ? ((await res.json()) as T) : refuse(res);
    });
  const postJson = <T>(path: string, body: unknown) => post<T>(path, JSON.stringify(body), "application/json");

  return {
    authHeaders: auth,
    fileUrl: (key: string) => `${base}/files/${key}`,

    /** Hands over the answer piece by piece. Fails unless the answer arrived completely. */
    chat: (req: ChatRequest, onEvent: (event: StreamEvent) => void, signal?: AbortSignal): Promise<void> =>
      patiently(TIMEOUT, signal, async (stop, alive) => {
        const res = await fetchImpl(`${base}/chat`, { method: "POST", headers: { ...auth, "Content-Type": "application/json", Accept: "text/event-stream" }, body: JSON.stringify(req), signal: stop });
        if (!res.ok) return refuse(res);
        let finished = false;
        let broken: unknown;
        const events = createEventReader((event) => {
          if (event.e === "done" || event.e === "error") finished = true;
          try {
            onEvent(event);
          } catch (e) {
            broken ??= e;
          }
        });
        const reader = res.body!.getReader();
        const decoder = new TextDecoder();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          alive();
          events.push(decoder.decode(value, { stream: true }));
          if (broken) {
            void reader.cancel().catch(() => {});
            throw new ApiError(-1, broken instanceof Error ? broken.message : "handler failed");
          }
        }
        events.end();
        if (!finished) throw new ApiError(0, "cut off");
      }),

    sync: (req: SyncRequest) => postJson<SyncResponse>("/sync", req),

    /** Ids of the memories closest in meaning, best first. */
    nearest: async (query: string, k = 8): Promise<string[]> => (await postJson<Array<{ id: string; score: number }>>("/search", { query, k })).filter((r) => r.score > NEAR).map((r) => r.id),

    upload: async (bytes: ArrayBuffer, mime: string, thumbOf?: string): Promise<{ key: string }> =>
      post(`/upload${thumbOf ? `?thumb_of=${encodeURIComponent(thumbOf)}` : ""}`, bytes, mime, LONG_TIMEOUT),

    /** Has a small tool written, changed or repaired. */
    tool: (req: { ask: string; html?: string; problems?: string[] }): Promise<{ html: string }> => post("/tool", JSON.stringify(req), "application/json", LONG_TIMEOUT),
    askForTool: async (question: string): Promise<string> => (await postJson<{ text: string }>("/tool", { question })).text,

    transcribe: async (bytes: ArrayBuffer, mime: string): Promise<string> => (await post<{ text: string }>("/transcribe", bytes, mime, LONG_TIMEOUT)).text,

    /** Whether the server answers, and which version it runs. */
    health: () =>
      patiently(TIMEOUT, undefined, async (signal) => {
        const res = await fetchImpl(`${base}/health`, { signal });
        return res.ok ? ((await res.json()) as { ok: boolean; version?: number }) : refuse(res);
      }),
  };
}

export type Api = ReturnType<typeof createApi>;
