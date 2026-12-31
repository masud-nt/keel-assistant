import type { Entry } from "./entry";
import { wordsOf } from "./names";

export type Hit = { entry: Entry; score: number };

type Doc = { title: string[]; tags: string[]; body: string[] };

/** Attribute keys that are bookkeeping, not words the user would search for. */
const PRIVATE_ATTRS = new Set(["file", "done_at", "completions", "repeat", "color", "steps", "focus", "hue", "brief", "deadline", "html", "before", "data", "ask", "asked", "alarm"]);

/** Words that say nothing about what a sentence is about. */
const STOP = new Set(
  (
    "a about add after all also am an and any anything are as ask at be because been before being but by can check could day days did do does doing done " +
    "for from get give go going got had has have having he her here him his how i if im in into is it its just keep know last let lets like list make me " +
    "mean might mine more my need new next no not note now of off ok okay on one or our out over please put really remember remind reminder said say see set she " +
    "should show so some something stuff task tasks tell than thanks that the their them then there these they thing things think this time to today tomorrow " +
    "tonight too up update us use very want was we week were what whats when where which who why will with work would yes yesterday yet you your"
  ).split(" "),
);

// Entries are never changed in place, so a changed entry is a new key and the old words are collected with it.
const docs = new WeakMap<Entry, Doc>();

function docOf(e: Entry): Doc {
  let d = docs.get(e);
  if (!d) {
    const tags: string[] = [e.kind];
    for (const [k, v] of Object.entries(e.attrs ?? {})) {
      if (PRIVATE_ATTRS.has(k)) continue;
      if (typeof v === "string" || typeof v === "number") tags.push(String(v));
      else if (Array.isArray(v)) for (const x of v) if (typeof x === "string") tags.push(x);
    }
    d = { title: wordsOf(e.title), tags: wordsOf(tags.join(" ")), body: wordsOf(e.body ?? "") };
    docs.set(e, d);
  }
  return d;
}

/** True when two words differ by one letter added, missing, changed or swapped with its neighbour. */
function oneTypo(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.slice(i) === long.slice(i + 1);
}

function wordMatch(q: string, w: string, minPrefix: number): number {
  if (q === w) return 1;
  if (q.length >= minPrefix && w.startsWith(q)) return 0.8;
  if (w.length >= 4 && q.length - w.length <= 3 && q.startsWith(w)) return 0.7;
  if (q.length >= 5 && (oneTypo(q, w) || (w.length > q.length && oneTypo(q, w.slice(0, q.length))))) return 0.5;
  return 0;
}

function best(q: string, words: string[], minPrefix: number): number {
  let top = 0;
  for (const w of words) {
    const s = wordMatch(q, w, minPrefix);
    if (s > top) top = s;
    if (top === 1) break;
  }
  return top;
}

const fieldScore = (q: string, d: Doc, minPrefix: number) =>
  Math.max(10 * best(q, d.title, minPrefix), 5 * best(q, d.tags, minPrefix), 3 * best(q, d.body, minPrefix));

/**
 * Instant text search over what is on the phone.
 * - "all" (the search box): every word has to match something, prefixes included.
 * - "any" (finding what a sentence is about): meaningful words count, rare ones more.
 */
export function search(entries: Iterable<Entry>, query: string, opts: { mode?: "all" | "any"; limit?: number } = {}): Hit[] {
  const any = opts.mode === "any";
  const words = [...new Set(wordsOf(query))].filter((w) => !any || (!STOP.has(w) && w.length > 1));
  if (!words.length) return [];
  const minPrefix = any ? 4 : 1;

  const rows: Array<{ entry: Entry; scores: number[] }> = [];
  const seen = words.map(() => 0);
  let total = 0;
  for (const entry of entries) {
    if (entry.deleted_at) continue;
    total++;
    const d = docOf(entry);
    const scores = words.map((q) => fieldScore(q, d, minPrefix));
    if (any ? scores.every((s) => s === 0) : scores.some((s) => s === 0)) continue;
    scores.forEach((s, i) => (seen[i] += s > 0 ? 1 : 0));
    rows.push({ entry, scores });
  }
  const weight = seen.map((n) => (any ? Math.log(1 + total / (n || 1)) : 1));
  return rows
    .map(({ entry, scores }) => ({ entry, score: scores.reduce((sum, s, i) => sum + s * weight[i], 0) }))
    .sort((a, b) => b.score - a.score || (a.entry.updated_at < b.entry.updated_at ? 1 : -1))
    .slice(0, opts.limit ?? 50);
}

const ASKS = /\?\s*$|\?\s|^(what|who|whom|whose|when|where|which|why|how|did|do|does|is|are|was|were|have|has|can|could|should|find|show|list|search|look up|tell me|give me|remind me (what|who|when|where|how))\b/i;

/** Whether a message asks for something, rather than telling something. Used to decide if it is worth searching further. */
export const isQuestion = (text: string): boolean => ASKS.test(text.trim());
