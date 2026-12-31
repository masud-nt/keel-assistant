import type { Zone } from "@pa/shared";
import type { LocalMessage } from "../data/storage";

export type ThreadRow = { type: "message"; key: string; message: LocalMessage } | { type: "day"; key: string; day: string };

/** The conversation, newest first: the list that draws it is upside down. */
export function threadOf(messages: Iterable<LocalMessage>, zone: Zone, thread?: string): ThreadRow[] {
  const late = (m: LocalMessage) => (m.state ? 1 : 0);
  const sorted = [...messages].filter((m) => !m.deleted_at && m.thread === thread).sort((a, b) => late(b) - late(a) || (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  const rows: ThreadRow[] = [];
  sorted.forEach((message, i) => {
    rows.push({ type: "message", key: message.id, message });
    if (message.state) return;
    const day = zone.toLocal(message.created_at).date;
    const older = sorted[i + 1];
    if (!older || zone.toLocal(older.created_at).date !== day) rows.push({ type: "day", key: `day-${day}`, day });
  });
  return rows;
}

const NAME = 42;
/** A name for a conversation, from the first thing said in it. */
export function nameFor(text: string): string {
  const line = text.trim().split("\n")[0].replace(/\s+/g, " ");
  if (!line) return "Photos";
  const short = line.length <= NAME ? line : `${line.slice(0, NAME).replace(/\s+\S*$/, "")}…`;
  return short[0].toUpperCase() + short.slice(1);
}

export type Suggestion = { label: string; /** What is sent, or put in the box when it still needs words. */ text: string; fill?: true };

/** A few things worth asking, given how the day looks. */
export function suggestionsFor(p: { minute: number; late: number; today: number; waiting: number; total: number }): Suggestion[] {
  if (p.total < 3) {
    return [
      { label: "Add a call", text: "Call with Nadia tomorrow at 3 pm about pricing", fill: true },
      { label: "Add a task", text: "Fix the checkout bug before Friday, it's urgent", fill: true },
      { label: "Save an idea", text: "Idea: a loyalty card that works across all my shops", fill: true },
    ];
  }
  const ask = (label: string): Suggestion => ({ label, text: label });
  const out: Suggestion[] = [];
  if (p.minute >= 17 * 60) out.push(ask("What did I finish today?"), ask("What does tomorrow look like?"));
  else out.push(ask("What should I do first?"));
  if (p.waiting) out.push(ask("Who am I waiting on?"));
  if (p.late > 2) out.push(ask("Move everything late to sensible days"));
  out.push(ask("What's coming up this week?"), ask("What have I been neglecting?"));
  return out.slice(0, 5);
}
