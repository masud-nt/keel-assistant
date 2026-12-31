import type { Entry } from "./entry";
import { wordsOf } from "./names";

/** Facts with a name of their own, such as a phone number. Each is one attribute, so two phones can change two of them. */
const PREFIX = "f_";
export type OwnField = { key: string; label: string; value: string };

export const fieldKey = (label: string): string => PREFIX + wordsOf(label).join("_").slice(0, 40);
export const fieldLabel = (key: string): string => {
  const words = key.slice(PREFIX.length).replace(/_/g, " ");
  return words && words[0].toUpperCase() + words.slice(1);
};

export function fieldsOf(e: Pick<Entry, "attrs">): OwnField[] {
  return Object.entries(e.attrs ?? {}).flatMap(([key, v]) =>
    key.startsWith(PREFIX) && key.length > PREFIX.length && (typeof v === "string" || typeof v === "number") && String(v).trim() ? [{ key, label: fieldLabel(key), value: String(v) }] : [],
  );
}

export type FieldKind = "phone" | "email" | "link" | "text";
/** What a tap on it can do. A long number is only a phone number when it is called one, or written like one. */
export function fieldKind(label: string, value: string): FieldKind {
  const v = value.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return "email";
  if (/^https?:\/\/\S+$/i.test(v) || (/^(?:[a-z\d-]+\.)+[a-z]{2,}(?:\/\S*)?$/i.test(v) && !/\d$/.test(v))) return "link";
  if (/^\+?[\d\s()./-]{6,20}$/.test(v) && (v.startsWith("+") || /phone|mobile|cell|tel|whatsapp|number|contact/i.test(label))) return "phone";
  return "text";
}

/** A sort of thing Keel has learned: what it is called, and which facts belong to it. */
export type OwnType = { name: string; fields: string[] };
/** Kinds the app is made of. They need no description, unless they have been given fields. */
const KNOWN = new Set(["task", "event", "idea", "note", "decision", "person", "project", "preference", "image", "link", "discussion", "habit", "timer", "goal", "type", "tool", "thread"]);
/** Kinds that hold the app together. Nobody files anything under these. */
const INTERNAL = new Set(["type", "thread"]);
export const isInternal = (e: Pick<Entry, "kind">): boolean => INTERNAL.has(e.kind);
export const isKnownKind = (kind: string): boolean => KNOWN.has(kind);

const labels = (e: Entry): string[] => (Array.isArray(e.attrs?.fields) ? e.attrs.fields.filter((x): x is string => typeof x === "string") : []);
export const typesOf = (entries: Iterable<Entry>): OwnType[] => [...entries].flatMap((e) => (e.kind === "type" && !e.deleted_at ? [{ name: e.title, fields: labels(e) }] : []));
