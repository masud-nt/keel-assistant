import { createApi, ApiError } from "./client";

type Call = { url: string; init: RequestInit };
function fakeFetch(status: number, body: unknown, calls: Call[] = []) {
  return Object.assign(
    async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    },
    { calls },
  );
}
const cfg = { baseUrl: "http://10.0.2.2:8787/", token: "devtoken" };

describe("createApi", () => {
  it("chat sends bearer + JSON and returns the result", async () => {
    const calls: Call[] = [];
    const api = createApi(cfg, fakeFetch(200, { message_id: "m1", reply: "ok", receipt: { changes: [], summary: "" }, partial: false }, calls) as never);
    const r = await api.chat("hello", [{ key: "me/2026/12/a.jpg", mime: "image/jpeg" }]);
    expect(r).toMatchObject({ message_id: "m1", reply: "ok" });
    expect(calls[0].url).toBe("http://10.0.2.2:8787/chat");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer devtoken");
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ text: "hello", attachments: [{ key: "me/2026/12/a.jpg", mime: "image/jpeg" }] });
  });

  it("202 → {queued:true}", async () => {
    const api = createApi(cfg, fakeFetch(202, { message_id: "m2", queued: true }) as never);
    expect(await api.chat("x")).toEqual({ message_id: "m2", queued: true });
  });

  it("409 undo → ApiError status 409 code changed_since", async () => {
    const api = createApi(cfg, fakeFetch(409, { error: "changed_since" }) as never);
    await expect(api.undo("m1")).rejects.toMatchObject({ status: 409, code: "changed_since" });
  });

  it("401 → ApiError 401", async () => {
    const api = createApi(cfg, fakeFetch(401, { error: "unauthorized" }) as never);
    const err = await api.getSettings().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(401);
  });

  it("upload sends raw body with Content-Type and thumb_of query", async () => {
    const calls: Call[] = [];
    const api = createApi(cfg, fakeFetch(201, { key: "me/2026/12/a.jpg.thumb.jpg", bytes: 3, mime: "image/jpeg" }, calls) as never);
    const bytes = new Uint8Array([1, 2, 3]).buffer;
    await api.upload(bytes, "image/jpeg", "me/2026/12/a.jpg");
    expect(calls[0].url).toBe("http://10.0.2.2:8787/upload?thumb_of=me%2F2026%2F12%2Fa.jpg");
    expect((calls[0].init.headers as Record<string, string>)["Content-Type"]).toBe("image/jpeg");
    expect(calls[0].init.body).toBe(bytes);
  });

  it("transcribe returns text; today/entry/messages hit the right paths", async () => {
    const calls: Call[] = [];
    const api = createApi(cfg, fakeFetch(200, { text: "hi" }, calls) as never);
    expect(await api.transcribe(new ArrayBuffer(1), "audio/m4a")).toBe("hi");
    await api.today();
    await api.entry("abc");
    await api.messages(20);
    expect(calls.map((c) => c.url.replace("http://10.0.2.2:8787", ""))).toEqual(["/transcribe", "/today", "/entries/abc", "/messages?limit=20"]);
  });

  it("fileUrl joins base and key; authHeaders has the bearer", () => {
    const api = createApi(cfg, fakeFetch(200, {}) as never);
    expect(api.fileUrl("me/2026/12/a.jpg")).toBe("http://10.0.2.2:8787/files/me/2026/12/a.jpg");
    expect(api.authHeaders()).toEqual({ Authorization: "Bearer devtoken" });
  });

  it("network failure → ApiError status 0 code network", async () => {
    const api = createApi(cfg, (async () => {
      throw new TypeError("Network request failed");
    }) as never);
    await expect(api.getSettings()).rejects.toMatchObject({ status: 0, code: "network" });
  });
});
