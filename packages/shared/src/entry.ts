import { z } from "zod";

export const EntryStatus = z.enum(["open", "done", "dropped", "waiting"]);
export type EntryStatus = z.infer<typeof EntryStatus>;

export const Priority = z.enum(["urgent", "high", "normal", "low"]);
export type Priority = z.infer<typeof Priority>;

const isoDateTime = z.string().datetime({ offset: true });

export const EntryInput = z.object({
  kind: z.string().min(1),
  title: z.string().min(1),
  body: z.string().optional(),
  attrs: z.record(z.string(), z.unknown()).optional(),
  status: EntryStatus.optional(),
  priority: Priority.optional(),
  due_at: isoDateTime.optional(),
  remind_at: isoDateTime.optional(),
  scheduled_for: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  source_message: z.string().optional(),
});
export type EntryInput = z.infer<typeof EntryInput>;

/** Partial update. Reserved fields accept null to clear them. `attrs`, when present, replaces the whole attrs object. */
export const EntryPatch = EntryInput.partial().extend({
  status: EntryStatus.nullable().optional(),
  priority: Priority.nullable().optional(),
  due_at: isoDateTime.nullable().optional(),
  remind_at: isoDateTime.nullable().optional(),
  scheduled_for: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});
export const CLEARABLE_FIELDS = ["status", "priority", "due_at", "remind_at", "scheduled_for"] as const;
export type EntryPatch = z.infer<typeof EntryPatch>;

export type Entry = EntryInput & {
  id: string;
  owner: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string;
};

export const LinkInput = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  relation: z.string().min(1),
});
export type LinkInput = z.infer<typeof LinkInput>;

export type Link = LinkInput & { id: string; deleted_at?: string; updated_at?: string };

export type SyncCursor = { ts: string; id: string };
