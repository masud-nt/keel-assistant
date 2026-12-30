/** The first `n` characters, without cutting an emoji in half. Half of one is broken text that databases refuse. */
export const cut = (s: string, n: number): string => (s.length > n ? s.slice(0, n).replace(/[\uD800-\uDBFF]$/, "") : s);
