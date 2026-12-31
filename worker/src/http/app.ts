import { Hono } from "hono";
import type { z } from "zod";
import { encodeEvent, isQuestion, type ContextItem, type StreamEvent } from "@pa/shared";
import { AUDIO_MIMES, MAX_AUDIO_BYTES, minutesOf, TranscribeError } from "../ai/transcribe";
import { entryText } from "../ai/embed";
import { count, photosOf } from "../accounts/members";
import { BadCursorError, type Store } from "../db/store";
import { answer, type CallModel, errorCode } from "../engine/run";
import { answerTool, writeTool } from "../engine/tool";
import type { Env } from "../env";
import { IMAGE_MIMES, MAX_IMAGE_BYTES, newMediaKey, ownsKey, thumbKeyFor } from "../media/keys";
import { accounts } from "./accounts";
import { giveBack, maintenance, member, withinLimit, type App, type C } from "./auth";
import { ChatBody, SearchBody, SyncBody, ToolBody } from "./schemas";

export type Deps = {
  store(env: Env): Store;
  embed(env: Env, texts: string[]): Promise<number[][]>;
  transcribe(env: Env, bytes: ArrayBuffer): Promise<string>;
  /** `params` overrides the model's own settings (evals only). */
  call(env: Env, params?: Record<string, unknown>): CallModel;
  migrate(env: Env): Promise<void>;
};

export class BadRequest extends Error {}

/** How long a question may wait for memories found by meaning. The phone has already sent the obvious ones. */
const LOOKUP_MS = 900;
const EMBED_BATCH = 32;
/** For each member. Everyone shares 10 GB. */
const DAILY_PHOTOS = 100;
/** A tool takes about as much of the allowance as this many messages. */
const TOOL_COSTS = 3;

export async function readBody<T>(c: C, schema: z.ZodType<T, unknown>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new BadRequest("invalid JSON body");
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw new BadRequest(r.error.issues.slice(0, 5).map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  return r.data;
}

/** Whose data it is, and overrides for the evals. Those only work when ALLOW_DEV_OVERRIDES is set, which production never does. */
export function dev(c: C): { owner: string; model?: string; params?: Record<string, unknown> } {
  const owner = c.var.who.space;
  if (c.env.ALLOW_DEV_OVERRIDES !== "1") return { owner };
  const params = c.req.header("X-Params");
  return { owner: c.req.header("X-Owner") || owner, model: c.req.header("X-Model") || undefined, params: params ? JSON.parse(params) : undefined };
}

const mimeOf = (c: C) => (c.req.header("Content-Type") ?? "").split(";")[0].trim().toLowerCase();

export function createApp(deps: Deps, extend?: (app: Hono<App>) => void) {
  const app = new Hono<App>();

  app.onError((err, c) => {
    if (err instanceof BadRequest || err instanceof BadCursorError) return c.json({ error: err.message }, 400);
    console.error("unhandled", err);
    return c.json({ error: "internal_error" }, 500);
  });
  app.notFound((c) => c.json({ error: "not_found" }, 404));
  // Android would keep a copy of answers otherwise, also after someone has signed out.
  app.use("*", async (c, next) => {
    await next();
    if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", "no-store");
  });

  accounts(app, deps);

  /**
   * Applies the bundled schema with the Worker's own database login. Running it again is safe.
   * `?reembed=1` also makes the embeddings from before accounts existed again: vectors from two models don't compare.
   */
  app.post("/admin/migrate", maintenance, async (c) => {
    const owner = c.env.OWNER_ID;
    await deps.migrate(c.env);
    if (c.req.query("reembed") === "1") {
      await deps.store(c.env).resetEmbeddings(owner);
      c.executionCtx.waitUntil(fillEmbeddings(deps, c.env, owner, 20));
    }
    return c.json({ ok: true });
  });

  // Everything from here on works with someone's data.
  app.use("*", member);

  extend?.(app);

  app.post("/chat", async (c) => {
    const req = await readBody(c, ChatBody);
    const { owner, model, params } = dev(c);
    const photos = req.photos ?? [];
    if (photos.some((p) => !ownsKey(owner, p.key))) throw new BadRequest("unknown photo");

    const [allowed, images, extra] = await Promise.all([
      withinLimit(c),
      Promise.all(photos.map((p) => loadImage(c.env, p.key, p.mime))),
      req.mode === "chat" && isQuestion(req.text) ? findByMeaning(c.env, owner, req.text) : [],
    ]);
    if (!allowed) return c.json({ error: "daily_limit" }, 429);
    const seen = images.filter((x): x is string => !!x);
    return stream(answer(req, { models: model ? [model] : modelsFor(c.env, seen.length > 0), call: deps.call(c.env, params), images: seen, extra }), () => giveBack(c));
  });

  /** Writes a small tool, or answers a question one of them asks. */
  app.post("/tool", async (c) => {
    const req = await readBody(c, ToolBody);
    const { model } = dev(c);
    const by = "question" in req ? 1 : TOOL_COSTS;
    if (!(await withinLimit(c, by))) return c.json({ error: "daily_limit" }, 429);
    const models = model ? [model] : (c.env.TOOL_MODELS ?? c.env.ASSISTANT_MODELS).split(",").map((m) => m.trim()).filter(Boolean);
    try {
      if ("question" in req) return c.json({ text: await answerTool(req.question, models[0], deps.call(c.env)) });
      const made = await writeTool(req, models, deps.call(c.env));
      if (made) return c.json(made);
      giveBack(c, by);
      return c.json({ error: "no_tool" }, 422);
    } catch (e) {
      giveBack(c, by);
      const quota = errorCode(e) === "quota";
      return c.json({ error: quota ? "quota" : "unavailable" }, quota ? 429 : 503);
    }
  });

  app.post("/sync", async (c) => {
    const { cursor, ops, limit } = await readBody(c, SyncBody);
    const { owner } = dev(c);
    const result = await deps.store(c.env).sync(owner, ops, cursor, limit);
    if (ops.some((op) => op.t === "entry")) c.executionCtx.waitUntil(fillEmbeddings(deps, c.env, owner));
    return c.json(result);
  });

  app.post("/search", async (c) => {
    const { query, k } = await readBody(c, SearchBody);
    const [vector] = await deps.embed(c.env, [query]);
    return c.json(await deps.store(c.env).nearest(dev(c).owner, vector, k));
  });

  app.post("/upload", async (c) => {
    const mime = mimeOf(c);
    if (!IMAGE_MIMES[mime]) return c.json({ error: "unsupported_media_type" }, 415);
    if (Number(c.req.header("Content-Length") ?? "0") > MAX_IMAGE_BYTES) return c.json({ error: "too_large" }, 413);
    const { owner } = dev(c);
    const thumbOf = c.req.query("thumb_of");
    if (!thumbOf && c.var.who.limited && !(await count(c.env, photosOf(owner), DAILY_PHOTOS))) return c.json({ error: "daily_limit" }, 429);
    const bytes = await c.req.arrayBuffer();
    if (bytes.byteLength > MAX_IMAGE_BYTES) return c.json({ error: "too_large" }, 413);
    if (bytes.byteLength === 0) throw new BadRequest("empty body");
    if (thumbOf && (!ownsKey(owner, thumbOf) || !(await c.env.MEDIA.head(thumbOf)))) throw new BadRequest("invalid thumb_of");
    const key = thumbOf ? thumbKeyFor(thumbOf) : newMediaKey(owner, mime, new Date(), crypto.randomUUID());
    await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: mime } });
    return c.json({ key, bytes: bytes.byteLength, mime }, 201);
  });

  app.get("/files/*", async (c) => {
    const key = decodeURIComponent(c.req.path.slice("/files/".length));
    const file = ownsKey(dev(c).owner, key) ? await c.env.MEDIA.get(key) : null;
    if (!file) return c.json({ error: "not_found" }, 404);
    return new Response(file.body, {
      headers: { "Content-Type": file.httpMetadata?.contentType ?? "application/octet-stream", "Cache-Control": "private, max-age=31536000, immutable" },
    });
  });

  app.post("/transcribe", async (c) => {
    if (!AUDIO_MIMES.has(mimeOf(c))) return c.json({ error: "unsupported_media_type" }, 415);
    if (Number(c.req.header("Content-Length") ?? "0") > MAX_AUDIO_BYTES) return c.json({ error: "too_large" }, 413);
    const audio = await c.req.arrayBuffer();
    if (audio.byteLength > MAX_AUDIO_BYTES) return c.json({ error: "too_large" }, 413);
    if (audio.byteLength === 0) throw new BadRequest("empty body");
    const minutes = minutesOf(audio.byteLength);
    if (!(await withinLimit(c, minutes))) return c.json({ error: "daily_limit" }, 429);
    try {
      return c.json({ text: await deps.transcribe(c.env, audio) });
    } catch (e) {
      giveBack(c, minutes);
      if (e instanceof TranscribeError) return c.json({ error: "no_speech" }, 422);
      throw e;
    }
  });

  async function findByMeaning(env: Env, owner: string, text: string): Promise<ContextItem[]> {
    const search = async () => {
      const [vector] = await deps.embed(env, [text]);
      const hits = await deps.store(env).nearest(owner, vector, 6);
      return hits.map((h): ContextItem => ({
        id: h.id,
        group: "related",
        kind: h.kind,
        title: h.title,
        ...(h.project ? { project: h.project } : {}),
        ...(h.body ? { note: h.body.slice(0, 240) } : {}),
      }));
    };
    const late = new Promise<ContextItem[]>((resolve) => setTimeout(() => resolve([]), LOOKUP_MS));
    return Promise.race([search().catch((e) => (console.warn("lookup failed", e instanceof Error ? e.message : e), [])), late]);
  }

  return app;
}

/** Embeds whatever has no embedding yet: new items, changed ones, and any that failed before. */
export async function fillEmbeddings(deps: Deps, env: Env, owner: string, batches = 1): Promise<void> {
  try {
    const store = deps.store(env);
    for (let n = 0; n < batches; n++) {
      const entries = await store.unembedded(owner, EMBED_BATCH);
      if (!entries.length) return;
      const vectors = await deps.embed(env, entries.map(entryText));
      await store.setEmbeddings(owner, entries.map((e, i) => ({ id: e.id, embedding: vectors[i] })));
    }
  } catch (e) {
    console.warn("embedding skipped", e instanceof Error ? e.message : e);
  }
}

/** Models to try, best first. Photos go to the one that can see. */
export function modelsFor(env: Env, photos: boolean): string[] {
  const list = [...(photos ? [env.VISION_MODEL] : []), ...env.ASSISTANT_MODELS.split(",")].map((m) => m.trim()).filter(Boolean);
  return [...new Set(list)];
}

export async function loadImage(env: Env, key: string, mime: string): Promise<string | undefined> {
  const file = await env.MEDIA.get(key);
  return file ? `data:${mime};base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}` : undefined;
}

/** `failed` is called when the answer ends in an error. */
function stream(events: AsyncGenerator<StreamEvent>, failed: () => void): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      // Something to read straight away, so the phone knows it got through.
      controller.enqueue(encoder.encode(": hello\n\n"));
    },
    async pull(controller) {
      try {
        const next = await events.next();
        if (next.done) return controller.close();
        if (next.value.e === "error") failed();
        controller.enqueue(encoder.encode(encodeEvent(next.value)));
      } catch (e) {
        console.error("stream failed", e);
        failed();
        controller.enqueue(encoder.encode(encodeEvent({ e: "error", code: "internal" })));
        controller.close();
      }
    },
    async cancel() {
      await events.return(undefined);
    },
  });
  return new Response(body, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform" } });
}
