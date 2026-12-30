import { expect, it } from "vitest";
import { transcribeAudio, TranscribeError } from "../../src/ai/transcribe";

/** Whisper as measured on 30 December 2026: it makes up a word for silence, unless it looks for a voice first. */
const whisper = (said: string) => ({ run: async (_model: string, input: { vad_filter?: boolean }) => ({ text: said || (input.vad_filter ? "" : "You") }) }) as unknown as Ai;
const audio = new ArrayBuffer(8);

it("hears nothing in silence", async () => {
  await expect(transcribeAudio(whisper(""), audio)).rejects.toThrow(TranscribeError);
});
it("writes down what was said", async () => {
  await expect(transcribeAudio(whisper(" Call the landlord. "), audio)).resolves.toBe("Call the landlord.");
});
