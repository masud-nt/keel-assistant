import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, type Api } from "../api/client";

export const MIN_RECORD_MS = 1000;

/** Live on-device dictation (tap mode). */
export type SpeechAdapter = {
  request(): Promise<boolean>;
  start(): void;
  stop(): void;
  setListener(fn: ((text: string, isFinal: boolean) => void) | null): void;
};

/** Audio recording for the hold-to-record mode (transcribed on the server). */
export type RecorderAdapter = {
  request(): Promise<boolean>;
  start(): Promise<void>;
  stop(): Promise<{ uri: string | null; durationMs: number }>;
  read(uri: string): Promise<ArrayBuffer>;
  discard(uri: string): Promise<void>;
};

export type VoiceMode = "idle" | "dictating" | "recording" | "transcribing";

export function useVoice(o: { api: Pick<Api, "transcribe"> | null; onText(text: string): void; speech: SpeechAdapter; recorder: RecorderAdapter }) {
  const [mode, setMode] = useState<VoiceMode>("idle");
  const [error, setError] = useState<string | null>(null);
  const modeRef = useRef<VoiceMode>("idle");
  /** True while the user's finger is down on a hold. Release can happen before recording has started. */
  const holdingRef = useRef(false);
  const onTextRef = useRef(o.onText);
  onTextRef.current = o.onText;
  const set = (m: VoiceMode) => {
    modeRef.current = m;
    setMode(m);
  };

  useEffect(() => {
    o.speech.setListener((text, isFinal) => {
      onTextRef.current(text);
      if (isFinal && modeRef.current === "dictating") set("idle");
    });
    return () => o.speech.setListener(null);
  }, [o.speech]);

  const tap = useCallback(async () => {
    setError(null);
    if (modeRef.current === "dictating") {
      o.speech.stop();
      set("idle");
      return;
    }
    if (modeRef.current !== "idle") return;
    if (!(await o.speech.request())) {
      setError("Microphone permission needed");
      return;
    }
    o.speech.start();
    set("dictating");
  }, [o.speech]);

  const holdStart = useCallback(async () => {
    setError(null);
    if (modeRef.current !== "idle") return;
    holdingRef.current = true;
    if (!(await o.recorder.request())) {
      holdingRef.current = false;
      setError("Microphone permission needed");
      return;
    }
    try {
      await o.recorder.start();
    } catch {
      holdingRef.current = false;
      setError("Couldn't start recording");
      return;
    }
    set("recording");
    // Released while we were still starting (e.g. during the permission prompt): stop and discard now.
    if (!holdingRef.current) await finishRecording(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.recorder]);

  const holdEnd = useCallback(async () => {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    if (modeRef.current !== "recording") return; // still starting — holdStart finishes it
    await finishRecording();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.api, o.recorder]);

  async function finishRecording(discardOnly = false) {
    const { uri, durationMs } = await o.recorder.stop();
    if (!uri || discardOnly || durationMs < MIN_RECORD_MS) {
      if (uri) await o.recorder.discard(uri);
      setError("Hold longer to record");
      set("idle");
      return;
    }
    set("transcribing");
    try {
      if (!o.api) throw new ApiError(0, "network");
      const text = await o.api.transcribe(await o.recorder.read(uri), "audio/m4a");
      onTextRef.current(text);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 422 ? "Didn't catch that" : e instanceof ApiError && e.status === 0 ? "Can't reach server" : "Couldn't transcribe");
    } finally {
      await o.recorder.discard(uri);
      set("idle");
    }
  }

  return { mode, error, tap, holdStart, holdEnd };
}
