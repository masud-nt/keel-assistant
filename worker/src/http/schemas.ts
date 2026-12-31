import { z } from "zod";
import { ENTRY_STATUSES, ID_LENGTH, isTimeZone, MAX_CONTEXT_ITEMS, PRIORITIES, type ChatRequest, type Op } from "@pa/shared";

// Record ids are made on the phone. Ids from version 1 were made by the database, in the same shape.
const id = z.string().regex(new RegExp(`^[a-z0-9]{1,${ID_LENGTH + 4}}$`));
const instant = z.iso.datetime({ offset: true });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
/** A time of day, or "" for never. */
const rhythm = z.union([clock, z.literal("")]);
const words = (max: number) => z.string().max(max);

const settings = z.object({ tz: z.string().refine(isTimeZone, "unknown timezone"), brief_time: rhythm, review_time: rhythm }).partial();

const entrySet = z.object({
  kind: words(40).min(1).optional(),
  title: words(500).min(1).optional(),
  body: words(20_000).optional(),
  source_message: id.optional(),
  status: z.enum(ENTRY_STATUSES).nullish(),
  priority: z.enum(PRIORITIES).nullish(),
  due_at: instant.nullish(),
  remind_at: instant.nullish(),
  scheduled_for: day.nullish(),
  attrs: z.record(z.string(), z.unknown()).optional(),
  deleted: z.boolean().optional(),
});

const cause = z.string().max(60).optional();
const op = z.discriminatedUnion("t", [
  z.object({ t: z.literal("entry"), id, set: entrySet, at: instant, cause }),
  z.object({ t: z.literal("link"), id, from: id, to: id, relation: words(40).min(1), at: instant, deleted: z.boolean().optional(), cause }),
  z.object({ t: z.literal("message"), id, role: z.enum(["user", "assistant"]), content: words(20_000), receipt: z.any().optional(), model: words(100).optional(), thread: id.optional(), deleted: z.boolean().optional(), at: instant }),
  z.object({ t: z.literal("settings"), set: settings, at: instant }),
]);

export const MAX_OPS = 200;
export const SyncBody = z.object({
  cursor: z.string().max(200).nullable().default(null),
  ops: z.array(op).max(MAX_OPS).default([]),
  limit: z.number().int().min(1).max(500).default(200),
}) as unknown as z.ZodType<{ cursor: string | null; ops: Op[]; limit: number }, unknown>;

const item = z.object({
  id,
  group: z.enum(["focus", "today", "overdue", "upcoming", "waiting", "someday", "tracking", "done", "related"]),
  kind: words(40),
  title: words(500),
  project: words(500).optional(),
  when: words(20).optional(),
  due: words(20).optional(),
  priority: z.enum(PRIORITIES).optional(),
  repeat: words(60).optional(),
  brief: z.literal(true).optional(),
  deadline: z.enum(["fixed", "flexible"]).optional(),
  ongoing: z.literal(true).optional(),
  state: words(200).optional(),
  fields: z.record(words(60), words(200)).optional(),
  people: z.array(words(100)).max(10).optional(),
  note: words(4000).optional(),
  photo: z.literal(true).optional(),
  recent: z.literal(true).optional(),
});

/** What the phone sends stays well below this. More would cost everyone who shares the allowance. */
const MAX_CONTEXT = 60_000;

export const ChatBody = z
  .object({
    mode: z.enum(["chat", "brief", "plan", "steps", "catchup"]),
    text: words(12_000).transform((s) => s.trim()),
    context: z.object({
      now: instant,
      tz: words(60),
      items: z.array(item).max(MAX_CONTEXT_ITEMS),
      projects: z.array(words(200)).max(60),
      types: z.array(z.object({ name: words(60), fields: z.array(words(60)).max(20) })).max(20).optional(),
      about: z.array(words(400)).max(30),
      turns: z.array(z.object({ role: z.enum(["user", "assistant"]), text: words(1000) })).max(12),
      rhythm: z.object({ brief: rhythm, review: rhythm }).optional(),
      load: z.record(z.string(), z.number()).optional(),
      hidden: z.number().optional(),
    }),
    photos: z.array(z.object({ key: words(200), mime: words(60) })).max(4).optional(),
  })
  .refine((b) => JSON.stringify(b.context).length <= MAX_CONTEXT, "context too long")
  .refine((b) => b.mode !== "chat" || b.text || b.photos?.length, "text or photos required") as unknown as z.ZodType<ChatRequest, unknown>;

export const ToolBody = z.union([
  z.object({ ask: words(4000).min(1), html: words(30_000).optional(), problems: z.array(words(300)).max(8).optional() }),
  z.object({ question: words(2000).min(1) }),
]);
export const SearchBody = z.object({ query: words(500).min(1), k: z.number().int().min(1).max(20).default(8) });
export const SettingsBody = settings;
