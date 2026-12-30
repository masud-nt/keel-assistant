import { parseWhen, type Action, type Entry, type Zone } from "@pa/shared";

/** What should happen to an unfinished item. `mine` is set once the user has picked it, and nothing changes it after that. */
export type Choice = ({ do: "day"; day: string } | { do: "done" } | { do: "drop" }) & { why?: string; mine?: true };
export type Choices = Readonly<Record<string, Choice>>;

type On = { today: string; /** The earliest day something can move to. */ first: string; zone: Zone };

/** Adds what the assistant suggests. */
export function withSuggestions(choices: Choices, items: Entry[], actions: Action[], { today, first, zone }: On): Choices {
  const known = new Map(items.map((e) => [e.id, e]));
  const next: Record<string, Choice> = { ...choices };
  for (const a of actions) {
    if (a.do !== "suggest") continue;
    const e = known.get(a.id);
    if (!e || next[a.id]?.mine) continue;
    const why = a.why ? { why: a.why } : {};
    if (a.drop) {
      next[a.id] = { do: "drop", ...why };
      continue;
    }
    let day = parseWhen(a.day, today)?.date;
    if (!day) continue;
    const deadline = e.due_at ? zone.toLocal(e.due_at).date : undefined;
    // Once a deadline has gone by, any day is as good as the next.
    if (deadline && deadline >= first && day > deadline) day = deadline;
    if (day < first) day = first;
    next[a.id] = { do: "day", day, ...why };
  }
  return next;
}

/** A day for everything that has none yet. */
export const withTheRest = (choices: Choices, items: Entry[], days: ReadonlyMap<string, string>): Choices =>
  Object.fromEntries(items.flatMap((e): Array<[string, Choice]> => (choices[e.id] ? [[e.id, choices[e.id]]] : days.has(e.id) ? [[e.id, { do: "day", day: days.get(e.id)! }]] : [])));

export const toActions = (items: Entry[], choices: Choices): Action[] =>
  items.flatMap((e): Action[] => {
    const c = choices[e.id];
    if (!c) return [];
    return [c.do === "day" ? { do: "edit", id: e.id, day: c.day } : { do: c.do, id: e.id }];
  });

/** What the button is about to do, or has done. */
export function applyText(items: Entry[], choices: Choices, when: "next" | "done" = "next"): string {
  const count = (what: Choice["do"]) => items.filter((e) => choices[e.id]?.do === what).length;
  const parts = [["finish", "finished", count("done")] as const, ["move", "moved", count("day")] as const, ["drop", "dropped", count("drop")] as const].flatMap(([will, did, n]) => (n ? [`${when === "done" ? did : will} ${n}`] : []));
  const text = parts.join(", ") || "nothing to change";
  return text[0].toUpperCase() + text.slice(1);
}
