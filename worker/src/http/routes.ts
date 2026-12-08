import { Hono, type Context } from "hono";
import { z } from "zod";
import { EntryInput, EntryPatch, LinkInput, type Change, type Message, type SyncCursor } from "@pa/shared";
import type { Env } from "../env";
import { NotFoundError, type MemoryRepository } from "../repo/memory-repository";
import { entryEmbeddingText } from "../ai/embed";
import { bearerAuth } from "./auth";
import { ModelUnavailableError, type RunResult } from "../assistant/run";
import { undoMessage, ChangedSinceError } from "../assistant/undo";
import { buildEntryDetail, buildToday } from "../assistant/today";
import { AUDIO_MIMES, MAX_AUDIO_BYTES, TranscribeError } from "../ai/transcribe";
import { IMAGE_MIMES, MAX_IMAGE_BYTES, newMediaKey, ownsKey, thumbKeyFor } from "../media/keys";

export type AssistantCall = {
  owner: string;
  messageId: string;
  history: Message[];
  userText: string;
  tz: string;
  now: Date;
  modelOverride?: string;
  /** Image entries created from this message's attachments (the model links them). */
  attachments?: Array<{ id: string; title: string }>;
  /** Changes made before the model ran (image entries); prepended to the receipt. */
  preChanges?: Change[];
};

export type AppDeps = {
  repo: (env: Env) => MemoryRepository;
  embed: (env: Env, text: string) => Promise<number[]>;
  assistant: (env: Env, args: AssistantCall) => Promise<RunResult>;
  transcribe?: (env: Env, bytes: ArrayBuffer) => Promise<string>;
};

class BadRequest extends Error {}

const RecallBody = z.object({ query: z.string().min(1), k: z.number().int().min(1).max(20).default(8), kind: z.string().optional() });
const SyncQuery = z.object({ limit: z.coerce.number().int().min(1).max(500).default(200) });
const Attachment = z.object({
  key: z.string().min(1),
  thumb_key: z.string().min(1).optional(),
  mime: z.string().min(1),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  bytes: z.number().int().nonnegative().optional(),
});
const ChatBody = z
  .object({ text: z.string().max(8000).default(""), attachments: z.array(Attachment).max(10).default([]) })
  .transform((b) => ({ ...b, text: b.text.trim() }))
  .refine((b) => b.text.length > 0 || b.attachments.length > 0, "text or attachments required");
const UndoBody = z.object({ message_id: z.string().min(1) });
const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const SettingsBody = z.object({
  tz: z
    .string()
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "unknown timezone")
    .optional(),
  brief_time: HHMM.optional(),
  review_time: HHMM.optional(),
});
const MessagesQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).default(30) });

const CursorSchema = z.object({
  ts: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/),
  id: z.string().min(1),
});

async function body<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new BadRequest("invalid JSON body");
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw new BadRequest(r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  return r.data;
}

function b64urlEncode(s: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(s: string): string {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(b, (ch) => ch.charCodeAt(0)));
}
export function encodeCursor(c: SyncCursor | null): string | null {
  return c ? b64urlEncode(JSON.stringify(c)) : null;
}
export function decodeCursor(s: string | undefined): SyncCursor | null {
  if (!s) return null;
  try {
    return CursorSchema.parse(JSON.parse(b64urlDecode(s)));
  } catch {
    throw new BadRequest("invalid cursor");
  }
}

export function createApp(deps: AppDeps) {
  const app = new Hono<{ Bindings: Env }>();

  app.onError((err, c) => {
    if (err instanceof BadRequest) return c.json({ error: err.message }, 400);
    if (err instanceof NotFoundError) return c.json({ error: "not_found" }, 404);
    if (err instanceof ChangedSinceError) return c.json({ error: "changed_since" }, 409);
    console.error("unhandled", err);
    return c.json({ error: "internal_error" }, 500);
  });
  app.notFound((c) => c.json({ error: "not_found" }, 404));

  app.get("/health", (c) => c.json({ ok: true }));

  app.use("*", bearerAuth);

  app.get("/today", async (c) => {
    const d = dev(c);
    const repo = deps.repo(c.env);
    const settings = await repo.getSettings(d.owner);
    return c.json(await buildToday(repo, d.owner, settings.tz, d.now));
  });

  app.get("/entries/:id", async (c) => {
    const detail = await buildEntryDetail(deps.repo(c.env), dev(c).owner, c.req.param("id"));
    if (!detail) throw new NotFoundError();
    return c.json(detail);
  });

  app.post("/entries", async (c) => {
    const input = await body(c, EntryInput);
    const embedding = await deps.embed(c.env, entryEmbeddingText(input));
    const entry = await deps.repo(c.env).createEntry(dev(c).owner, input, embedding);
    return c.json(entry, 201);
  });

  app.patch("/entries/:id", async (c) => {
    const patch = await body(c, EntryPatch);
    const repo = deps.repo(c.env);
    const owner = dev(c).owner;
    const id = c.req.param("id");
    let embedding: number[] | undefined;
    if (patch.title !== undefined || patch.body !== undefined || patch.attrs !== undefined || patch.kind !== undefined) {
      const current = await repo.getEntry(owner, id);
      if (!current) throw new NotFoundError();
      embedding = await deps.embed(c.env, entryEmbeddingText({ ...current, ...patch }));
    }
    return c.json(await repo.updateEntry(owner, id, patch, { embedding }));
  });

  app.delete("/entries/:id", async (c) => {
    await deps.repo(c.env).softDelete(dev(c).owner, c.req.param("id"));
    return c.body(null, 204);
  });

  app.post("/links", async (c) => {
    const input = await body(c, LinkInput);
    return c.json(await deps.repo(c.env).link(dev(c).owner, input), 201);
  });

  app.get("/sync", async (c) => {
    const q = SyncQuery.safeParse({ limit: c.req.query("limit") });
    if (!q.success) throw new BadRequest("invalid limit");
    const cursor = decodeCursor(c.req.query("cursor"));
    const page = await deps.repo(c.env).changesSince(dev(c).owner, cursor, q.data.limit);
    return c.json({ ...page, next: encodeCursor(page.next) });
  });

  /** Dev-only overrides (eval harness): X-Owner, X-Model, X-Now. Ignored unless ALLOW_DEV_OVERRIDES=1. */
  const dev = (c: Context<{ Bindings: Env }>) => {
    const on = c.env.ALLOW_DEV_OVERRIDES === "1";
    const nowHdr = on ? c.req.header("X-Now") : undefined;
    const now = nowHdr && !Number.isNaN(Date.parse(nowHdr)) ? new Date(nowHdr) : new Date();
    return {
      owner: (on && c.req.header("X-Owner")) || c.env.OWNER_ID,
      model: (on && c.req.header("X-Model")) || undefined,
      now,
    };
  };

  app.post("/chat", async (c) => {
    const { text, attachments } = await body(c, ChatBody);
    const d = dev(c);
    const repo = deps.repo(c.env);
    for (const a of attachments) {
      for (const k of [a.key, a.thumb_key].filter((x): x is string => !!x)) {
        if (!ownsKey(d.owner, k) || !(await c.env.MEDIA.head(k))) throw new BadRequest(`unknown attachment ${k}`);
      }
    }
    const [recent, settings] = await Promise.all([repo.recentMessages(d.owner, 20), repo.getSettings(d.owner)]);
    // Unprocessed (queued) user messages are not shown to the model, so they can't be acted on twice.
    const history = recent.filter((m) => m.processed).slice(-10);
    const userMsg = await repo.addMessage(d.owner, { role: "user", content: text, processed: false });
    // Attachments are filed deterministically as image entries before the model runs; the model only links them.
    const imgTitle = text ? text.slice(0, 60) : "Photo";
    const preChanges: Change[] = [];
    const images: Array<{ id: string; title: string }> = [];
    try {
      for (const a of attachments) {
        const input = { kind: "image", title: imgTitle, attrs: { file: a }, source_message: userMsg.id };
        const e = await repo.createEntry(d.owner, input, await deps.embed(c.env, entryEmbeddingText(input)), { causeMessage: userMsg.id });
        images.push({ id: e.id, title: e.title });
        preChanges.push({ op: "created", entry_id: e.id, kind: "image", title: e.title });
      }
    } catch (e) {
      // Don't leave half the photos behind: a resend would create them again.
      for (const img of images) await repo.softDelete(d.owner, img.id, { causeMessage: userMsg.id }).catch(() => {});
      throw e;
    }
    let result: RunResult;
    try {
      result = await deps.assistant(c.env, {
        owner: d.owner,
        messageId: userMsg.id,
        history,
        userText: text,
        tz: settings.tz,
        now: d.now,
        modelOverride: d.model,
        attachments: images,
        preChanges,
      });
    } catch (e) {
      if (e instanceof ModelUnavailableError) {
        console.warn("assistant unavailable", e.message);
        return c.json({ message_id: userMsg.id, queued: true }, 202);
      }
      throw e;
    }
    // Mark the user message processed (with its receipt) first, so a later failure can't cause a replay.
    await repo.finishMessage(d.owner, userMsg.id, { processed: true, partial: result.partial || undefined, receipt: result.receipt });
    const reply = await repo.addMessage(d.owner, { role: "assistant", content: result.reply, model: d.model ?? c.env.ASSISTANT_MODEL });
    await repo.finishMessage(d.owner, reply.id, { receipt: result.receipt });
    return c.json({ message_id: userMsg.id, reply: result.reply, receipt: result.receipt, partial: result.partial });
  });

  app.post("/undo", async (c) => {
    const { message_id } = await body(c, UndoBody);
    const d = dev(c);
    const repo = deps.repo(c.env);
    return c.json(await undoMessage(repo, (t) => deps.embed(c.env, t), d.owner, message_id));
  });

  app.get("/messages", async (c) => {
    const q = MessagesQuery.safeParse({ limit: c.req.query("limit") });
    if (!q.success) throw new BadRequest("invalid limit");
    return c.json(await deps.repo(c.env).recentMessages(dev(c).owner, q.data.limit));
  });

  app.get("/settings", async (c) => c.json(await deps.repo(c.env).getSettings(dev(c).owner)));

  app.put("/settings", async (c) => {
    const patch = await body(c, SettingsBody);
    return c.json(await deps.repo(c.env).putSettings(dev(c).owner, patch));
  });

  app.post("/upload", async (c) => {
    const mime = (c.req.header("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
    if (!IMAGE_MIMES[mime]) return c.json({ error: "unsupported_media_type" }, 415);
    const len = Number(c.req.header("Content-Length") ?? "0");
    if (len > MAX_IMAGE_BYTES) return c.json({ error: "too_large" }, 413);
    const body = await c.req.arrayBuffer();
    if (body.byteLength > MAX_IMAGE_BYTES) return c.json({ error: "too_large" }, 413);
    if (body.byteLength === 0) throw new BadRequest("empty body");
    const owner = dev(c).owner;
    const thumbOf = c.req.query("thumb_of");
    let key: string;
    if (thumbOf) {
      if (!ownsKey(owner, thumbOf) || !(await c.env.MEDIA.head(thumbOf))) throw new BadRequest("invalid thumb_of");
      key = thumbKeyFor(thumbOf);
    } else {
      key = newMediaKey(owner, mime, new Date(), crypto.randomUUID());
    }
    await c.env.MEDIA.put(key, body, { httpMetadata: { contentType: mime } });
    return c.json({ key, bytes: body.byteLength, mime }, 201);
  });

  app.post("/transcribe", async (c) => {
    const mime = (c.req.header("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
    if (!AUDIO_MIMES.has(mime)) return c.json({ error: "unsupported_media_type" }, 415);
    if (Number(c.req.header("Content-Length") ?? "0") > MAX_AUDIO_BYTES) return c.json({ error: "too_large" }, 413);
    const audio = await c.req.arrayBuffer();
    if (audio.byteLength > MAX_AUDIO_BYTES) return c.json({ error: "too_large" }, 413);
    if (audio.byteLength === 0) throw new BadRequest("empty body");
    if (!deps.transcribe) throw new Error("transcribe not configured");
    try {
      return c.json({ text: await deps.transcribe(c.env, audio) });
    } catch (e) {
      if (e instanceof TranscribeError) return c.json({ error: "no_speech" }, 422);
      throw e;
    }
  });

  app.get("/files/*", async (c) => {
    const key = decodeURIComponent(c.req.path.slice("/files/".length));
    if (!ownsKey(dev(c).owner, key)) return c.json({ error: "not_found" }, 404);
    const obj = await c.env.MEDIA.get(key);
    if (!obj) return c.json({ error: "not_found" }, 404);
    return new Response(obj.body, {
      headers: {
        "Content-Type": obj.httpMetadata?.contentType ?? "application/octet-stream",
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  });

  app.post("/recall", async (c) => {
    const b = await body(c, RecallBody);
    const vec = await deps.embed(c.env, b.query);
    return c.json(await deps.repo(c.env).searchSimilar(dev(c).owner, vec, b.k, { kind: b.kind }));
  });

  return app;
}
