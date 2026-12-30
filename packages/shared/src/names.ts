/** Words that carry no meaning in a company, project or person name. "a" is not here: it is a real name in this app. */
const NAME_FILLER = new Set(
  "the my our company startup project venture business brand team app client partner account inc ltd llc co store shop mr mrs ms".split(" "),
);
const TITLE_FILLER = new Set("the an to my our".split(" "));

const SEPARATORS = /[\s!-/:-@[-`{-~\u2018\u2019\u201c\u201d\u2013\u2014\u2026\u00b7\u2022]+/;

/** Lowercase words without accents or punctuation. Letters of any script are kept. */
export function wordsOf(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['\u2019]s\b/g, "")
    .split(SEPARATORS)
    .filter(Boolean);
}

function nameWords(name: string): string[] {
  const all = wordsOf(name);
  const significant = all.filter((w) => !NAME_FILLER.has(w));
  return significant.length ? significant : all;
}

/**
 * Finds what a person means by a short name: "B" is "Company B", "tech studio" is "TechStudio".
 * @param strict a name that says more than a known one is something else: "Coffee shop C" is not "Shop C"
 */
export function findByName<T extends { title: string }>(name: string, items: Iterable<T>, strict = false): T | undefined {
  const want = nameWords(name);
  if (!want.length) return undefined;
  const key = want.join("");
  let best: T | undefined;
  let bestGap = Infinity;
  for (const item of items) {
    const have = nameWords(item.title);
    if (!have.length) continue;
    if (have.join("") === key) return item;
    if (strict && have.length < want.length) continue;
    const [small, big] = have.length <= want.length ? [have, want] : [want, have];
    const gap = big.length - small.length;
    if (gap < bestGap && small.every((w) => big.includes(w))) {
      best = item;
      bestGap = gap;
    }
  }
  return best;
}

const sameKey = (words: (s: string) => string[]) => (a: string, b: string): boolean => words(a).join("") !== "" && words(a).join("") === words(b).join("");
/** True when two names are written the same, apart from case, accents, spaces and punctuation. */
export const sameName = sameKey(wordsOf);
/** The same, and "B" is also "Company B". */
export const sameNameInShort = sameKey(nameWords);

/** True when two titles say the same thing apart from case, punctuation and small words. */
export function sameTitle(a: string, b: string): boolean {
  const key = (s: string) =>
    wordsOf(s)
      .filter((w) => !TITLE_FILLER.has(w))
      .sort()
      .join(" ");
  const ka = key(a);
  return ka !== "" && ka === key(b);
}
