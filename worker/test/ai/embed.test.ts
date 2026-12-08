import { describe, it, expect } from "vitest";
import { embedText, entryEmbeddingText, EMBED_MODEL, EMBED_DIM } from "../../src/ai/embed";

function fakeAi(vec: number[]) {
  const calls: Array<{ model: string; input: unknown }> = [];
  const ai = {
    run: async (model: string, input: unknown) => {
      calls.push({ model, input });
      return { shape: [1, vec.length], data: [vec] };
    },
  } as unknown as Ai;
  return { ai, calls };
}

describe("embedText", () => {
  it("returns a 768-length vector from bge-base-en-v1.5", async () => {
    const { ai, calls } = fakeAi(Array.from({ length: 768 }, (_, i) => i / 768));
    const v = await embedText(ai, "hello");
    expect(v).toHaveLength(EMBED_DIM);
    expect(EMBED_DIM).toBe(768);
    expect(calls[0].model).toBe(EMBED_MODEL);
    expect(EMBED_MODEL).toBe("@cf/baai/bge-base-en-v1.5");
  });

  it("throws on wrong dimension", async () => {
    const { ai } = fakeAi([0.1, 0.2]);
    await expect(embedText(ai, "hello")).rejects.toThrow(/dimension/);
  });
});

describe("entryEmbeddingText", () => {
  it("formats kind, title, body and attrs", () => {
    const t = entryEmbeddingText({ kind: "task", title: "Ship", body: "beta", attrs: { owner: "me" } });
    expect(t.startsWith("task: Ship\nbeta\n")).toBe(true);
    expect(t).toContain('"owner":"me"');
  });

  it("truncates to 2000", () => {
    const t = entryEmbeddingText({ kind: "note", title: "x", body: "y".repeat(5000) });
    expect(t.length).toBe(2000);
  });
});
