export type ChangeOp =
  | "created"
  | "updated"
  | "completed"
  | "rescheduled"
  | "reminder_set"
  | "linked"
  | "kind_registered";

export type Change = {
  op: ChangeOp;
  entry_id?: string;
  link_id?: string;
  kind?: string;
  title?: string;
  project?: string;
  details?: Record<string, unknown>;
};

export type Receipt = { changes: Change[]; summary: string };

export type Message = {
  id: string;
  owner: string;
  role: "user" | "assistant";
  content: string;
  receipt?: Receipt;
  processed: boolean;
  partial?: boolean;
  model?: string;
  created_at: string;
};

export type Settings = { tz: string; brief_time?: string; review_time?: string };

export type KindDef = { name: string; description: string; suggested_attrs: string[] };
