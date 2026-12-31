import type { Entry, Link, Message, Op, Settings } from "@pa/shared";
import type { StoredPhoto } from "../api/client";

/** A photo picked on the phone. `stored` is set once it has been uploaded. */
export type LocalPhoto = { uri: string; thumb: string; width: number; height: number; stored?: StoredPhoto };

/** A message as the phone keeps it. `state` is set while it waits for an answer, and such messages are not synced yet. */
export type LocalMessage = Message & {
  state?: "sending" | "queued";
  /** "quota": everyone's allowance for today is used up. "limit": this person's own number of messages is. */
  problem?: "offline" | "quota" | "limit" | "unavailable";
  photos?: LocalPhoto[];
  /** The item or project that was on screen. */
  focusId?: string;
  /** When it was written, which is what its days count from. */
  written?: string;
};

/** What is being written to the assistant and hasn't been sent. */
export type Draft = { text: string; photos: LocalPhoto[] };

/** Choices that belong to this phone, not to the user's memory. */
export type Prefs = {
  theme: "system" | "light" | "dark";
  lock: boolean;
  /** A quiet notification that takes text, so something can be saved without opening the app. */
  capture: boolean;
  /** Minutes of warning before events. 0 turns it off. */
  lead: number;
  /** Urgent items ring like an alarm. */
  alarms: boolean;
  haptics: boolean;
  /** "manual": a tap sends what was said. "conversation": a pause does, and then it listens again. */
  voice: "manual" | "conversation";
  /** How many seconds of silence end what someone says. */
  pause: number;
  /** Answers are read out in a conversation. */
  aloud: boolean;
  /** How Plan was last looked at. */
  plan: "list" | "month";
  /** Local days on which the brief and the review were last opened or dismissed. */
  briefSeen?: string;
  reviewSeen?: string;
  /** Today's brief, so it is written only once. */
  brief?: { day: string; text: string; top: string[] };
};
export const DEFAULT_PREFS: Prefs = { theme: "system", lock: false, capture: false, lead: 10, alarms: true, haptics: true, voice: "manual", pause: 2, aloud: false, plan: "list" };

export type Snapshot = {
  entries: Entry[];
  links: Link[];
  messages: LocalMessage[];
  outbox: Array<{ seq: number; op: Op }>;
  settings?: Settings;
  prefs?: Partial<Prefs>;
  draft?: Draft;
  cursor?: string | null;
};

/** Everything in one `write` is saved together, or not at all. */
export type Batch = {
  entries?: Entry[];
  links?: Link[];
  messages?: LocalMessage[];
  dropMessages?: string[];
  settings?: Settings;
  prefs?: Prefs;
  draft?: Draft;
  cursor?: string | null;
  /** Changes to send, in order. */
  push?: Op[];
  /** Outbox numbers that are finished. */
  sent?: number[];
  /** Forget all entries, links and synced messages first (the outbox and waiting messages stay). */
  reset?: boolean;
};

export type Storage = {
  load(): Snapshot;
  /** Returns the outbox numbers given to `push`. */
  write(b: Batch): number[];
};

/** Keeps everything in memory. For tests. */
export function memoryStorage(): Storage {
  const entries = new Map<string, Entry>();
  const links = new Map<string, Link>();
  const messages = new Map<string, LocalMessage>();
  const outbox = new Map<number, Op>();
  let seq = 0;
  let rest: Pick<Snapshot, "settings" | "prefs" | "draft" | "cursor"> = {};
  const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
  return {
    load: () => copy({ entries: [...entries.values()], links: [...links.values()], messages: [...messages.values()], outbox: [...outbox].map(([n, op]) => ({ seq: n, op })), ...rest }),
    write(b) {
      if (b.reset) {
        entries.clear();
        links.clear();
        for (const m of [...messages.values()]) if (!m.state) messages.delete(m.id);
      }
      b.entries?.forEach((e) => entries.set(e.id, copy(e)));
      b.links?.forEach((l) => links.set(l.id, copy(l)));
      b.messages?.forEach((m) => messages.set(m.id, copy(m)));
      b.dropMessages?.forEach((id) => messages.delete(id));
      b.sent?.forEach((n) => outbox.delete(n));
      if (b.settings) rest = { ...rest, settings: b.settings };
      if (b.prefs) rest = { ...rest, prefs: b.prefs };
      if (b.draft) rest = { ...rest, draft: copy(b.draft) };
      if (b.cursor !== undefined) rest = { ...rest, cursor: b.cursor };
      return (b.push ?? []).map((op) => {
        outbox.set(++seq, copy(op));
        return seq;
      });
    },
  };
}
