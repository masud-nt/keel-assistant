import { fieldsOf, type Entry } from "@pa/shared";

/** 40 times cheaper than the model version 1 used, and it reads far longer texts. */
export const EMBED_MODEL = "@cf/google/embeddinggemma-2";
export const EMBED_DIM = 768;
const MAX_CHARS = 4000;

export async function embedTexts(ai: Ai, texts: string[]): Promise<number[][]> {
  if (!texts.length) return [];
  const out = (await (ai as any).run(EMBED_MODEL, { input: texts, dimensions: EMBED_DIM })) as { data?: Array<number[] | { embedding?: number[] }> };
  const vectors = (out?.data ?? []).map((d) => (Array.isArray(d) ? d : (d?.embedding ?? [])));
  if (vectors.length !== texts.length || vectors.some((v) => v.length !== EMBED_DIM)) {
    throw new Error(`unexpected embeddings: ${vectors.length} for ${texts.length} texts, ${vectors[0]?.length ?? 0} dimensions`);
  }
  return vectors;
}

/** What an entry means, as text: its words, without bookkeeping such as file details and repeat rules. */
export function entryText(e: Pick<Entry, "kind" | "title" | "body" | "attrs">): string {
  const people = Array.isArray(e.attrs?.people) ? `with ${(e.attrs.people as string[]).join(", ")}` : "";
  const facts = fieldsOf(e).map((f) => `${f.label}: ${f.value}`).join(", ");
  return [`${e.kind}: ${e.title}`, people, facts, e.body].filter(Boolean).join("\n").slice(0, MAX_CHARS);
}
