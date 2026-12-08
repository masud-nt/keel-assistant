import type { Entry, EntryPatch, Message, Receipt, Settings } from "@pa/shared";

export type Attachment = { key: string; thumb_key?: string; mime: string; width?: number; height?: number; bytes?: number };
export type ChatResult = { message_id: string; reply: string; receipt: Receipt; partial: boolean };
export type Queued = { message_id: string; queued: true };
export type Today = { date: string; overdue: Entry[]; today: Entry[]; urgent: Entry[] };
export type EntryDetail = {
  entry: Entry;
  links: Array<{ id: string; relation: string; direction: "out" | "in"; other: { id: string; kind: string; title: string } }>;
  images: Array<{ id: string; title: string; file?: Attachment }>;
};
export type ApiConfig = { baseUrl: string; token: string };

export class ApiError extends Error {
  constructor(
    public status: number,
    public code?: string,
  ) {
    super(code ? `${status} ${code}` : `HTTP ${status}`);
    this.name = "ApiError";
  }
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export function createApi(cfg: ApiConfig, fetchImpl: FetchLike = fetch) {
  const base = cfg.baseUrl.replace(/\/+$/, "");
  const authHeaders = () => ({ Authorization: `Bearer ${cfg.token}` });

  async function request<T>(method: string, path: string, opts: { json?: unknown; raw?: BodyInit; contentType?: string } = {}): Promise<{ status: number; data: T }> {
    const headers: Record<string, string> = { ...authHeaders() };
    let body: BodyInit | undefined;
    if (opts.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opts.json);
    } else if (opts.raw !== undefined) {
      headers["Content-Type"] = opts.contentType ?? "application/octet-stream";
      body = opts.raw;
    }
    let res: Response;
    try {
      res = await fetchImpl(base + path, { method, headers, body });
    } catch {
      throw new ApiError(0, "network");
    }
    const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!res.ok) throw new ApiError(res.status, data?.error);
    return { status: res.status, data: data as T };
  }

  return {
    authHeaders,
    fileUrl: (key: string) => `${base}/files/${key}`,

    async chat(text: string, attachments?: Attachment[]): Promise<ChatResult | Queued> {
      const { status, data } = await request<ChatResult | Queued>("POST", "/chat", { json: attachments?.length ? { text, attachments } : { text } });
      return status === 202 ? { message_id: (data as Queued).message_id, queued: true } : data;
    },
    undo: async (messageId: string) => (await request<{ reverted: number }>("POST", "/undo", { json: { message_id: messageId } })).data,
    messages: async (limit = 30) => (await request<Message[]>("GET", `/messages?limit=${limit}`)).data,
    today: async () => (await request<Today>("GET", "/today")).data,
    entry: async (id: string) => (await request<EntryDetail>("GET", `/entries/${encodeURIComponent(id)}`)).data,
    patchEntry: async (id: string, patch: EntryPatch) => (await request<Entry>("PATCH", `/entries/${encodeURIComponent(id)}`, { json: patch })).data,
    async upload(bytes: Blob | ArrayBuffer, mime: string, thumbOf?: string) {
      const q = thumbOf ? `?thumb_of=${encodeURIComponent(thumbOf)}` : "";
      return (await request<{ key: string; bytes: number; mime: string }>("POST", `/upload${q}`, { raw: bytes as BodyInit, contentType: mime })).data;
    },
    transcribe: async (bytes: Blob | ArrayBuffer, mime: string) => (await request<{ text: string }>("POST", "/transcribe", { raw: bytes as BodyInit, contentType: mime })).data.text,
    getSettings: async () => (await request<Settings>("GET", "/settings")).data,
    putSettings: async (p: Partial<Settings>) => (await request<Settings>("PUT", "/settings", { json: p })).data,
  };
}

export type Api = ReturnType<typeof createApi>;
