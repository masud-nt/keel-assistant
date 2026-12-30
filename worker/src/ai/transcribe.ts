export const WHISPER_MODEL = "@cf/openai/whisper-large-v3-turbo";
export const AUDIO_MIMES = new Set(["audio/mp4", "audio/m4a", "audio/x-m4a", "audio/aac", "audio/mpeg", "audio/wav", "audio/webm"]);
/** Ten minutes, the most the phone records, is under 5 MB. */
export const MAX_AUDIO_BYTES = 6 * 1024 * 1024;
const MINUTE_BYTES = 500_000;
/** A minute costs the allowance about as much as three messages. */
export const minutesOf = (bytes: number): number => Math.ceil(bytes / MINUTE_BYTES);

export class TranscribeError extends Error {
  constructor(msg = "no_speech") {
    super(msg);
    this.name = "TranscribeError";
  }
}

export async function transcribeAudio(ai: Ai, bytes: ArrayBuffer): Promise<string> {
  // Without looking for a voice first, it writes "You" for a few seconds of silence.
  const out = (await (ai as any).run(WHISPER_MODEL, { audio: Buffer.from(bytes).toString("base64"), vad_filter: true })) as { text?: string };
  const text = (out?.text ?? "").trim();
  if (!text) throw new TranscribeError();
  return text;
}
