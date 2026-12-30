export const ENTRY_STATUSES = ["open", "done", "dropped", "waiting"] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

export const PRIORITIES = ["urgent", "high", "normal", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];

export type Attrs = Record<string, unknown>;

/** One memory: a task, an idea, a project, a person… `kind` is a free word and `attrs` holds whatever else it needs. */
export type Entry = {
  id: string;
  kind: string;
  title: string;
  body?: string;
  attrs?: Attrs;
  status?: EntryStatus;
  priority?: Priority;
  /** Deadline, or the start of an event. ISO instant. */
  due_at?: string;
  remind_at?: string;
  /** The local day the user plans to work on it. */
  scheduled_for?: string;
  source_message?: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string;
};

/** A change to an entry. Only the fields present change; null clears one. `attrs` merges key by key (null removes a key). */
export type EntrySet = {
  kind?: string;
  title?: string;
  body?: string;
  source_message?: string;
  status?: EntryStatus | null;
  priority?: Priority | null;
  due_at?: string | null;
  remind_at?: string | null;
  scheduled_for?: string | null;
  attrs?: Attrs;
  deleted?: boolean;
};

export type Relation = "part_of" | "attached_to" | (string & {});
export type Link = { id: string; from: string; to: string; relation: Relation; updated_at?: string; deleted_at?: string };

const FIELDS = ["kind", "title", "body", "source_message", "status", "priority", "due_at", "remind_at", "scheduled_for"] as const;

/** Applies a change. The phone uses this straight away; the server's SQL does the same thing. */
export function applySet(e: Entry | undefined, id: string, set: EntrySet, at: string): Entry {
  const next: Record<string, unknown> = { ...(e ?? { id, kind: "note", title: "Untitled", created_at: at }), updated_at: at };
  for (const f of FIELDS) {
    if (set[f] === null) delete next[f];
    else if (set[f] !== undefined) next[f] = set[f];
  }
  if (set.attrs) next.attrs = mergeAttrs(e?.attrs, set.attrs);
  if (set.deleted === true) next.deleted_at = at;
  if (set.deleted === false) delete next.deleted_at;
  return next as Entry;
}

function mergeAttrs(old: Attrs | undefined, change: Attrs): Attrs {
  const out: Attrs = { ...old };
  for (const [k, v] of Object.entries(change)) {
    if (v === null || v === undefined) delete out[k];
    else out[k] = v;
  }
  return out;
}
