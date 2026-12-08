import { useMemo, useRef } from "react";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from "expo-audio";
import { File } from "expo-file-system";
import type { RecorderAdapter, SpeechAdapter } from "./useVoice";

const MAX_RECORD_SECONDS = 600;

/** Android on-device dictation via expo-speech-recognition. */
export function useExpoSpeech(): SpeechAdapter {
  const listener = useRef<((t: string, final: boolean) => void) | null>(null);
  const last = useRef("");
  const finished = useRef(false);
  useSpeechRecognitionEvent("result", (e) => {
    const t = e.results[0]?.transcript ?? "";
    last.current = t;
    if (e.isFinal) finished.current = true;
    listener.current?.(t, e.isFinal);
  });
  useSpeechRecognitionEvent("end", () => {
    if (!finished.current) listener.current?.(last.current, true);
  });
  return useMemo<SpeechAdapter>(
    () => ({
      request: async () => (await ExpoSpeechRecognitionModule.requestPermissionsAsync()).granted,
      start: () => {
        last.current = "";
        finished.current = false;
        ExpoSpeechRecognitionModule.start({ lang: "en-US", interimResults: true, continuous: false, addsPunctuation: true });
      },
      stop: () => ExpoSpeechRecognitionModule.stop(),
      setListener: (fn) => {
        listener.current = fn;
      },
    }),
    [],
  );
}

/** Hold-to-record via expo-audio (AAC .m4a), capped at 10 minutes. */
export function useExpoRecorder(): RecorderAdapter {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const startedAt = useRef(0);
  return useMemo<RecorderAdapter>(
    () => ({
      request: async () => {
        const p = await requestRecordingPermissionsAsync();
        if (p.granted) await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        return p.granted;
      },
      start: async () => {
        await recorder.prepareToRecordAsync();
        recorder.recordForDuration(MAX_RECORD_SECONDS);
        startedAt.current = Date.now();
      },
      stop: async () => {
        await recorder.stop();
        return { uri: recorder.uri, durationMs: Date.now() - startedAt.current };
      },
      read: (uri) => new File(uri).arrayBuffer(),
      discard: async (uri) => {
        try {
          new File(uri).delete();
        } catch {
          /* already gone */
        }
      },
    }),
    [recorder],
  );
}
