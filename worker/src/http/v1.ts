import type { Hono, Next } from "hono";
import { z } from "zod";
import {
  bucketise,
  buildContext,
  idFromBytes,
  resolveActions,
  summarise,
  undoOps,
  zoneFor,
  type Action,
  type Entry,
  type EntrySet,
  type Op,
  type Receipt,
} from "@pa/shared";
import { answer } from "../engine/run";
import type { Env } from "../env";
import { ownsKey } from "../media/keys";
import { BadRequest, dev, fillEmbeddings, loadImage, modelsFor, readBody, type Deps } from "./app";
import type { App, C } from "./auth";
import { SettingsBody } from "./schemas";

const EVERYTHING = 5000;
const newId = () => idFromBytes(crypto.getRandomValues(new Uint8Array(20)));

const Attachment = z.looseObject({ key: z.string().min(1), thumb_key: z.string().optional(), mime: z.string().min(1) });
const ChatBody = z
  .object({ text: z.string().max(8000).default(""), attachments: z.array(Attachment).max(4).default([]) })
  .refine((b) => b.text.trim() || b.attachments.length, "text or attachments required");

/**
 * The first app's endpoints, on top of the new data layer, so a phone that hasn't been updated keeps working.
 * Delete this file (and its line in index.ts) once version 2 is on the phone.
 */
export const v1 = (deps: Deps) => (app: Hono<App>) => {
  const load = (env: Env, owner: string) => deps.store(env).sync(owner, [], null, EVERYTHING);

  /** These ways in skip the daily limit, and nobody who signs in needs them. */
  const firstApp = async (c: C, next: Next) => (c.var.who.firstApp ? next() : c.json({ error: "not_found" }, 404));
  for (const path of ["/undo", "/messages", "/today", "/entries/*", "/settings"]) app.use(path, firstApp);

  app.post("/chat", async (c, next) => {
    const raw = (await c.req.json().catch(() => null)) as { context?: unknown } | null;
    if (!raw || raw.context || !c.var.who.firstApp) return next();
    const { text, attachments } = await readBody(c, ChatBody);
    const { owner } = dev(c);
    if (attachments.some((a) => !ownsKey(owner, a.key))) throw new BadRequest("unknown attachment");

    const now = new Date();
    const store = deps.store(c.env);
    const all = await load(c.env, owner);
    const messageId = newId();
    const photos: Op[] = attachments.map((file) => ({
      t: "entry",
      id: newId(),
      set: { kind: "image", title: text.slice(0, 60) || "Photo", attrs: { file }, source_message: messageId },
      at: now.toISOString(),
      cause: messageId,
    }));
    const entries = [...all.entries, ...photos.map((p) => ({ ...(p as { id: string; set: EntrySet }).set, id: (p as { id: string }).id, created_at: now.toISOString(), updated_at: now.toISOString() }) as Entry)];
    const zone = zoneFor(all.settings.tz);
    const recent = [...all.messages].sort((a, b) => (a.created_at < b.created_at ? -1 : 1)).slice(-6);
    const context = buildContext({
      mode: "chat",
      text,
      entries: all.entries,
      links: all.links,
      turns: recent.map((m) => ({ role: m.role, text: m.content })),
      zone,
      now,
      recentIds: recent.flatMap((m) => m.receipt?.changes.flatMap((ch) => ch.entry_id ?? []) ?? []),
    });

    const images = (await Promise.all(attachments.map((a) => loadImage(c.env, a.key, a.mime)))).filter((x): x is string => !!x);
    const actions: Action[] = [];
    let reply = "";
    for await (const ev of answer({ mode: "chat", text, context }, { models: modelsFor(c.env, images.length > 0), call: deps.call(c.env), images })) {
      if (ev.e === "action") actions.push(ev.action);
      if (ev.e === "text") reply += ev.d;
      if (ev.e === "error") return c.json({ message_id: messageId, queued: true }, 202);
    }
    const { ops, changes } = resolveActions(actions, { entries, links: all.links, zone, now, newId, cause: messageId, photos: photos.map((p) => (p as { id: string }).id) });
    const receipt: Receipt = { changes, summary: summarise(changes) };
    reply = reply.trim() || (receipt.summary ? `${receipt.summary}.` : "Done.");
    const at = now.toISOString();
    await store.sync(owner, [...photos, ...ops, { t: "message", id: messageId, role: "user", content: text, receipt, at }, { t: "message", id: newId(), role: "assistant", content: reply, receipt, at: new Date(now.getTime() + 1).toISOString() }], null, 1);
    c.executionCtx.waitUntil(fillEmbeddings(deps, c.env, owner));
    return c.json({ message_id: messageId, reply, receipt, partial: false });
  });

  app.post("/undo", async (c) => {
    const { message_id } = await readBody(c, z.object({ message_id: z.string().min(1) }));
    const { owner } = dev(c);
    const all = await load(c.env, owner);
    const ops = undoOps(all.messages.find((m) => m.id === message_id)?.receipt?.changes ?? [], all, new Date().toISOString());
    if (ops.length) await deps.store(c.env).sync(owner, ops, null, 1);
    return c.json({ reverted: ops.length });
  });

  app.get("/messages", async (c) => {
    const limit = Math.min(50, Math.max(1, Number(c.req.query("limit")) || 30));
    const { messages } = await load(c.env, dev(c).owner);
    return c.json(messages.sort((a, b) => (a.created_at < b.created_at ? -1 : 1)).slice(-limit));
  });

  app.get("/today", async (c) => {
    const all = await load(c.env, dev(c).owner);
    const zone = zoneFor(all.settings.tz);
    const { date } = zone.toLocal(new Date());
    const b = bucketise(all.entries, date, zone);
    return c.json({ date, overdue: b.overdue, today: b.today, urgent: [...b.upcoming, ...b.someday].filter((e) => e.priority === "urgent") });
  });

  app.get("/entries/:id", async (c) => {
    const all = await load(c.env, dev(c).owner);
    const byId = new Map(all.entries.filter((e) => !e.deleted_at).map((e) => [e.id, e]));
    const entry = byId.get(c.req.param("id"));
    if (!entry) return c.json({ error: "not_found" }, 404);
    const links = all.links
      .filter((l) => !l.deleted_at && (l.from === entry.id || l.to === entry.id))
      .flatMap((l) => {
        const other = byId.get(l.from === entry.id ? l.to : l.from);
        return other ? [{ id: l.id, relation: l.relation, direction: l.from === entry.id ? "out" : "in", other }] : [];
      });
    return c.json({
      entry,
      links: links.map((l) => ({ ...l, other: { id: l.other.id, kind: l.other.kind, title: l.other.title } })),
      images: links.filter((l) => l.relation === "attached_to" && l.other.kind === "image").map((l) => ({ id: l.other.id, title: l.other.title, file: l.other.attrs?.file })),
    });
  });

  app.patch("/entries/:id", async (c) => {
    const set = (await c.req.json()) as EntrySet;
    const id = c.req.param("id");
    const { owner } = dev(c);
    const r = await deps.store(c.env).sync(owner, [{ t: "entry", id, set, at: new Date().toISOString() }], null, EVERYTHING);
    const entry = r.entries.find((e) => e.id === id);
    return entry && !r.rejected.length ? c.json(entry) : c.json({ error: "not_found" }, 404);
  });

  app.get("/settings", async (c) => c.json((await load(c.env, dev(c).owner)).settings));
  app.put("/settings", async (c) => {
    const set = await readBody(c, SettingsBody);
    return c.json((await deps.store(c.env).sync(dev(c).owner, [{ t: "settings", set, at: new Date().toISOString() }], null, 1)).settings);
  });
};
