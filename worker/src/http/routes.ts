import { Hono, type Context } from "hono";
import { z } from "zod";
import { EntryInput, EntryPatch, LinkInput, type SyncCursor } from "@pa/shared";
import type { Env } from "../env";
import { NotFoundError, type MemoryRepository } from "../repo/memory-repository";
import { entryEmbeddingText } from "../ai/embed";
import { bearerAuth } from "./auth";

export type AppDeps = {
  repo: (env: Env) => MemoryRepository;
  embed: (env: Env, text: string) => Promise<number[]>;
};

class BadRequest extends Error {}

const RecallBody = z.object({ query: z.string().min(1), k: z.number().int().min(1).max(20).default(8), kind: z.string().optional() });
const SyncQuery = z.object({ limit: z.coerce.number().int().min(1).max(500).default(200) });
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
    console.error("unhandled", err);
    return c.json({ error: "internal_error" }, 500);
  });
  app.notFound((c) => c.json({ error: "not_found" }, 404));

  app.get("/health", (c) => c.json({ ok: true }));

  app.use("*", bearerAuth);

  app.post("/entries", async (c) => {
    const input = await body(c, EntryInput);
    const embedding = await deps.embed(c.env, entryEmbeddingText(input));
    const entry = await deps.repo(c.env).createEntry(c.env.OWNER_ID, input, embedding);
    return c.json(entry, 201);
  });

  app.patch("/entries/:id", async (c) => {
    const patch = await body(c, EntryPatch);
    const repo = deps.repo(c.env);
    const owner = c.env.OWNER_ID;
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
    await deps.repo(c.env).softDelete(c.env.OWNER_ID, c.req.param("id"));
    return c.body(null, 204);
  });

  app.post("/links", async (c) => {
    const input = await body(c, LinkInput);
    return c.json(await deps.repo(c.env).link(c.env.OWNER_ID, input), 201);
  });

  app.get("/sync", async (c) => {
    const q = SyncQuery.safeParse({ limit: c.req.query("limit") });
    if (!q.success) throw new BadRequest("invalid limit");
    const cursor = decodeCursor(c.req.query("cursor"));
    const page = await deps.repo(c.env).changesSince(c.env.OWNER_ID, cursor, q.data.limit);
    return c.json({ ...page, next: encodeCursor(page.next) });
  });

  app.post("/recall", async (c) => {
    const b = await body(c, RecallBody);
    const vec = await deps.embed(c.env, b.query);
    return c.json(await deps.repo(c.env).searchSimilar(c.env.OWNER_ID, vec, b.k, { kind: b.kind }));
  });

  return app;
}
