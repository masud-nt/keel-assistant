import type { Entry, EntrySet, Link, Relation } from "./entry";
import type { Message, Receipt, Settings } from "./message";

/** A change made on the phone, waiting to reach the server. Ids are made on the phone, so sending one twice is harmless. */
export type EntryOp = { t: "entry"; id: string; set: EntrySet; at: string; cause?: string };
export type LinkOp = { t: "link"; id: string; from: string; to: string; relation: Relation; at: string; deleted?: boolean; cause?: string };
export type MessageOp = { t: "message"; id: string; role: Message["role"]; content: string; receipt?: Receipt; model?: string; /** The conversation it belongs to. None is the main one. */ thread?: string; /** Its words are removed for good. */ deleted?: boolean; at: string };
export type SettingsOp = { t: "settings"; set: Partial<Settings>; at: string };
export type Op = EntryOp | LinkOp | MessageOp | SettingsOp;

export type SyncRequest = { cursor: string | null; ops: Op[]; limit?: number };
export type SyncResponse = {
  entries: Entry[];
  links: Link[];
  messages: Message[];
  settings: Settings;
  cursor: string | null;
  more: boolean;
  /** Ids of changes the server refused. Sending them again won't help, so the phone lets go of them. */
  rejected: string[];
};

const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";
export const ID_LENGTH = 20;

/** Turns random bytes into a record id. The first character is a letter, so the database never reads it as a number. */
export function idFromBytes(bytes: ArrayLike<number>): string {
  let id = ID_CHARS[bytes[0] % 26];
  for (let i = 1; i < ID_LENGTH; i++) id += ID_CHARS[bytes[i] % ID_CHARS.length];
  return id;
}
