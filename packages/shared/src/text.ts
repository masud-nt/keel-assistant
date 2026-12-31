/** The first `n` characters, without cutting an emoji in half. Half of one is broken text that databases refuse. */
export const cut = (s: string, n: number): string => (s.length > n ? s.slice(0, n).replace(/[\uD800-\uDBFF]$/, "") : s);

/** The same text for the same value, whatever order its keys are in. The database gives them back sorted. */
export const stable = (value: unknown): string =>
  JSON.stringify(value ?? null, (_, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
