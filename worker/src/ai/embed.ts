import type { Entry } from "@pa/shared";

export const EMBED_MODEL = "@cf/baai/bge-base-en-v1.5";
export const EMBED_DIM = 768;
const MAX_CHARS = 2000;

export async function embedText(ai: Ai, text: string): Promise<number[]> {
  const out = (await (ai as any).run(EMBED_MODEL, { text: [text] })) as { data?: number[][] };
  const vec = out?.data?.[0];
  if (!Array.isArray(vec) || vec.length !== EMBED_DIM) {
    throw new Error(`embedding dimension mismatch: expected ${EMBED_DIM}, got ${vec?.length ?? "none"}`);
  }
  return vec;
}

export function entryEmbeddingText(e: Pick<Entry, "kind" | "title" | "body" | "attrs">): string {
  const attrs = e.attrs && Object.keys(e.attrs).length ? JSON.stringify(e.attrs) : "";
  return `${e.kind}: ${e.title}\n${e.body ?? ""}\n${attrs}`.slice(0, MAX_CHARS);
}
