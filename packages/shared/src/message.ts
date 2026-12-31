import type { EntrySet, Link } from "./entry";

export type ChangeOp =
  | "created"
  | "updated"
  | "completed"
  | "dropped"
  | "deleted"
  | "rescheduled"
  | "reminder_set"
  | "linked"
  | "setting"
  | "kind_registered";

/** One thing a message changed. `before` and `after` hold only the fields it touched, which is all undo needs. */
export type Change = {
  op: ChangeOp;
  entry_id?: string;
  kind?: string;
  title?: string;
  project?: string;
  before?: EntrySet;
  after?: EntrySet;
  links?: Array<Link & { was: "added" | "removed" }>;
  details?: Record<string, unknown>;
  settings?: { before: Partial<Settings>; after: Partial<Settings> };
  /** What couldn't be read as a day or time, word for word, so nobody counts on it: {remind: "when she lands"}. */
  unread?: Partial<Record<"day" | "due" | "remind" | "track", string>>;
};

/** Native pieces of UI the assistant can draw in the conversation. */
export type Block =
  | { type: "list"; title?: string; ids: string[] }
  | { type: "choices"; options: string[] }
  | { type: "table"; title?: string; columns: string[]; rows: string[][] }
  | { type: "stats"; title?: string; items: Array<{ label: string; value: string }> }
  | { type: "chart"; title?: string; unit?: string; bars: Array<{ label: string; value: number }> }
  | { type: "timeline"; title?: string; items: Array<{ when: string; text: string }> }
  | { type: "checklist"; title?: string; items: string[] }
  | { type: "html"; title?: string; html: string };

export type Receipt = { changes: Change[]; summary: string; blocks?: Block[]; undone?: boolean };

export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  receipt?: Receipt;
  model?: string;
  processed?: boolean;
  partial?: boolean;
  thread?: string;
  deleted_at?: string;
  created_at: string;
  updated_at?: string;
};

/** "" turns the brief or the review off. Left out, it comes at the usual time. */
export type Settings = { tz: string; brief_time?: string; review_time?: string };

/** When the day begins and ends for someone. */
export const rhythmOf = (s: Settings): { brief: string; review: string } => ({ brief: s.brief_time ?? "08:00", review: s.review_time ?? "21:00" });
