import { describe, it, expect } from "vitest";
import { callWorkersAi, neurons, readModelStream } from "../../src/engine/models";
import type { ModelEvent } from "../../src/engine/run";

/** A byte stream, like the ones Workers AI returns, that hands out one chunk after another. */
const stream = (...chunks: string[]) =>
  new ReadableStream({
    type: "bytes",
    async pull(c: ReadableByteStreamController) {
      await new Promise((r) => setTimeout(r));
      const next = chunks.shift();
      if (next !== undefined) c.enqueue(new TextEncoder().encode(next) as Uint8Array<ArrayBuffer>);
      if (!chunks.length) {
        c.close();
        // Someone may still be waiting for more than there is left.
        c.byobRequest?.respond(0);
      }
    },
  }) as ReadableStream<Uint8Array>;
const textOf = (events: ModelEvent[]) => events.map((e) => ("text" in e ? e.text : "")).join("");
const all = async (it: AsyncIterable<ModelEvent>) => {
  const out: ModelEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
};

describe("readModelStream", () => {
  it("reads both answer formats Workers AI uses, and skips reasoning", async () => {
    const got = await all(
      readModelStream(
        stream(
          'data: {"response":"He"}\n\ndata: {"resp',
          'onse":"y ü"}\n\n',
          'data: {"choices":[{"delta":{"reasoning_content":"hmm"}}]}\n\ndata: {"choices":[{"delta":{"content":" you"}}]}\n\n',
          'data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":3}}\n\ndata: [DONE]\n\n',
        ),
      ),
    );
    expect(textOf(got)).toBe("Hey ü you");
    expect(got.at(-1)).toEqual({ usage: { in: 12, out: 3 } });
  });
  it("passes the first words on at once, and later several at a time", async () => {
    const words = Array.from({ length: 200 }, (_, i) => `w${i} `);
    const got = await all(readModelStream(stream(...words.map((w) => `data: ${JSON.stringify({ id: "x".repeat(330), choices: [{ delta: { content: w } }] })}\n\n`))));
    expect(textOf(got)).toBe(words.join(""));
    expect(got.slice(0, 3)).toEqual([{ text: "w0 " }, { text: "w1 " }, { text: "w2 " }]);
    expect(got.length).toBeLessThan(60);
  });
  it("turns an error inside the stream into a failure", async () => {
    await expect(all(readModelStream(stream('data: {"errors":[{"message":"3040: Capacity"}]}\n\n')))).rejects.toThrow("3040");
  });
});

describe("callWorkersAi", () => {
  it("turns thinking off where the model allows it, and sends images only to models that see", async () => {
    const calls: Array<[string, any]> = [];
    const ai = { run: async (m: string, input: any) => (calls.push([m, input]), stream('data: {"response":"ok"}\n\n')) } as unknown as Ai;
    const call = callWorkersAi(ai);
    const prompt = { system: "s", user: "u", images: ["data:x"] };
    await all(call("@cf/google/gemma-4-26b-a4b-it", prompt, { maxTokens: 50 }));
    await all(call("@cf/zai-org/glm-4.7-flash", prompt, { maxTokens: 50 }));
    expect(calls[0][1]).toMatchObject({ stream: true, chat_template_kwargs: { enable_thinking: false } });
    expect(calls[0][1].messages[1].content).toEqual([{ type: "text", text: "u" }, { type: "image_url", image_url: { url: "data:x" } }]);
    expect(calls[1][1].messages[1].content).toBe("u");
  });
  it("gives up on a model that doesn't start answering", async () => {
    const ai = { run: async () => new ReadableStream({ type: "bytes" }) } as unknown as Ai;
    await expect(all(callWorkersAi(ai, { firstTokenMs: 20 })("@cf/zai-org/glm-4.7-flash", { system: "", user: "", images: [] }, { maxTokens: 5 }))).rejects.toThrow(/timeout/);
  });
});

describe("neurons", () => {
  it("prices a call from its tokens", () => {
    expect(neurons("@cf/google/gemma-4-26b-a4b-it", { in: 1_000_000, out: 0 })).toBe(9091);
    expect(neurons("unknown", { in: 10, out: 10 })).toBeUndefined();
  });
});
