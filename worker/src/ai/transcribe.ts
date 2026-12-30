export const WHISPER_MODEL = "@cf/openai/whisper-large-v3-turbo";
export const AUDIO_MIMES = new Set(["audio/mp4", "audio/m4a", "audio/x-m4a", "audio/aac", "audio/mpeg", "audio/wav", "audio/webm"]);
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

export class TranscribeError extends Error {
  constructor(msg = "no_speech") {
    super(msg);
    this.name = "TranscribeError";
  }
}

export async function transcribeAudio(ai: Ai, bytes: ArrayBuffer): Promise<string> {
  const out = (await (ai as any).run(WHISPER_MODEL, { audio: Buffer.from(bytes).toString("base64") })) as { text?: string };
  const text = (out?.text ?? "").trim();
  if (!text) throw new TranscribeError();
  return text;
}
