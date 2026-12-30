import { describe, it, expect } from "vitest";
import { embedTexts, entryText, EMBED_DIM } from "../../src/ai/embed";

const ai = (data: unknown) => ({ run: async () => ({ data }) }) as unknown as Ai;
const vec = Array.from({ length: EMBED_DIM }, () => 0.5);

describe("embedTexts", () => {
  it("reads both shapes of answer", async () => {
    expect(await embedTexts(ai([vec, vec]), ["a", "b"])).toEqual([vec, vec]);
    expect(await embedTexts(ai([{ embedding: vec }]), ["a"])).toEqual([vec]);
    expect(await embedTexts(ai(null), [])).toEqual([]);
  });
  it("refuses a wrong size or count, so bad vectors never reach the index", async () => {
    await expect(embedTexts(ai([[1, 2]]), ["a"])).rejects.toThrow(/unexpected/);
    await expect(embedTexts(ai([vec]), ["a", "b"])).rejects.toThrow(/unexpected/);
  });
});

describe("entryText", () => {
  it("is the words, not the bookkeeping", () => {
    expect(entryText({ kind: "task", title: "Deck", body: "Numbers", attrs: { people: ["Rafi"], file: { key: "k" }, repeat: "daily" } })).toBe("task: Deck\nwith Rafi\nNumbers");
    expect(entryText({ kind: "note", title: "x" })).toBe("note: x");
  });
});
