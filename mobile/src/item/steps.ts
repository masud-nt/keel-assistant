import { cut, type Entry } from "@pa/shared";

/** One line of an item's checklist, kept in `attrs.steps`. */
export type Step = { t: string; done?: true };

export function stepsOf(e: Pick<Entry, "attrs">): Step[] {
  const raw = e.attrs?.steps;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((s: { t?: unknown; done?: unknown } | null) => (s && typeof s.t === "string" && s.t ? [s.done ? { t: s.t, done: true as const } : { t: s.t }] : []));
}

export const withStep = (steps: Step[], text: string): Step[] => (text.trim() ? [...steps, { t: cut(text.trim(), 300) }] : steps);
export const withToggled = (steps: Step[], at: number): Step[] => steps.map((s, i) => (i === at ? (s.done ? { t: s.t } : { ...s, done: true }) : s));
export const withoutStep = (steps: Step[], at: number): Step[] => steps.filter((_, i) => i !== at);
export const withText = (steps: Step[], at: number, text: string): Step[] => (text.trim() ? steps.map((s, i) => (i === at ? { ...s, t: cut(text.trim(), 300) } : s)) : withoutStep(steps, at));
/** Where a step is now. The list may have changed since it was drawn. -1 when it is gone. */
export const placeOf = (steps: Step[], at: number, text: string): number => (steps[at]?.t === text ? at : steps.findIndex((s) => s.t === text));
export function moveStep(steps: Step[], from: number, to: number): Step[] {
  const next = [...steps];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
