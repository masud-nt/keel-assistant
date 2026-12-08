import { describe, it, expect } from "vitest";
import { transcribeAudio, TranscribeError, WHISPER_MODEL } from "../../src/ai/transcribe";

describe("transcribeAudio", () => {
  it("sends base64 audio and returns trimmed text", async () => {
    const calls: Array<{ model: string; input: { audio: string } }> = [];
    const ai = { run: async (model: string, input: { audio: string }) => (calls.push({ model, input }), { text: "  hello there \n" }) } as unknown as Ai;
    const text = await transcribeAudio(ai, new Uint8Array([104, 105]).buffer);
    expect(text).toBe("hello there");
    expect(calls[0].model).toBe(WHISPER_MODEL);
    expect(WHISPER_MODEL).toBe("@cf/openai/whisper-large-v3-turbo");
    expect(calls[0].input.audio).toBe("aGk=");
  });

  it("empty text → TranscribeError", async () => {
    const ai = { run: async () => ({ text: "   " }) } as unknown as Ai;
    await expect(transcribeAudio(ai, new Uint8Array([1]).buffer)).rejects.toBeInstanceOf(TranscribeError);
  });
});
