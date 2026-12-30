import { expect, it } from "vitest";
import { readModelStream } from "../../src/engine/models";

// The same reader as in test/engine, but on one of the runtime's own streams, which is what Workers AI returns.
it("reads a native stream: the first words at once, later ones a few at a time, and the last ones too", async () => {
  const words = Array.from({ length: 200 }, (_, i) => `w${i} `);
  const { readable, writable } = new IdentityTransformStream();
  const writing = (async () => {
    const writer = writable.getWriter();
    for (const w of words) await writer.write(new TextEncoder().encode(`data: ${JSON.stringify({ id: "x".repeat(330), choices: [{ delta: { content: w } }] })}\n\n`));
    await writer.write(new TextEncoder().encode('data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":200}}\n\ndata: [DONE]\n\n'));
    await writer.close();
  })();
  const got = [];
  for await (const e of readModelStream(readable)) got.push(e);
  await writing;
  expect(got.map((e) => ("text" in e ? e.text : "")).join("")).toBe(words.join(""));
  expect(got[0]).toEqual({ text: "w0 " });
  expect(got.at(-1)).toEqual({ usage: { in: 12, out: 200 } });
  expect(got.length).toBeLessThan(60);
});
