import type { EntryStatus, Priority } from "./entry";
import type { Block } from "./message";

type Fields = {
  project?: string | null;
  /** The local day to work on it: "2026-12-31", or in words, "friday". See `parseWhen`. */
  day?: string | null;
  /** Deadline or start time, local: "2026-12-31T17:00", "friday 17:00", or just the day. */
  due?: string | null;
  remind?: string | null;
  priority?: Priority;
  note?: string;
  repeat?: string | null;
  people?: string[];
  /** Named in every morning brief until it is done. */
  brief?: boolean;
  /** Facts with a name of their own: {"phone": "017…"}. null removes one. */
  fields?: Record<string, string | number | null>;
  /** What a person does in the project named next to it. */
  role?: string;
  deadline?: "fixed" | "flexible";
  /** Work without an end. */
  ongoing?: boolean;
  /** What goes on, in words: "6 minutes", "3 days ago", ["after dinner 20:00"], "taka", "8 glasses a day". */
  timer?: string;
  counter?: string;
  check?: string[];
  log?: string;
  goal?: string;
  /** The first number for a log or a goal. */
  value?: string | number;
  status?: Extract<EntryStatus, "open" | "waiting">;
};

/** What the assistant asks for. The server checks the shape; the phone works out what it means for the user's data. */
export type Action =
  | ({ do: "add"; kind: string; title: string } & Fields)
  | ({ do: "edit"; id: string; kind?: string; title?: string } & Fields)
  | { do: "done" | "drop" | "delete"; id: string }
  /** Describes photo number `n` of the message. */
  | { do: "photo"; n: number; title: string; text?: string; project?: string }
  /** Planning: a move the user can accept or refuse. Nothing changes until they do. */
  | { do: "suggest"; id: string; day?: string; drop?: boolean; why?: string }
  /** Breaking an item down: one step to add to its checklist. */
  | { do: "step"; title: string }
  /** Morning brief: what matters most today, in order. */
  | { do: "top"; ids: string[] }
  /** Once more, on something that is being tracked. */
  | { do: "tick"; id: string; value?: string | number; slot?: string }
  /** A small tool to build, or to change when it has an id. */
  | { do: "tool"; ask: string; id?: string; title?: string; project?: string }
  /** Keel's own settings: a time of day, or "off". */
  | { do: "settings"; brief?: string; review?: string }
  | { do: "show"; block: Block };
