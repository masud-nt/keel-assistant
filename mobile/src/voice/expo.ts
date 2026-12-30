import { AudioModule, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, type AudioRecorder } from "expo-audio";
import { Directory, File, Paths } from "expo-file-system";
import { ExpoSpeechRecognitionModule as Recognition } from "expo-speech-recognition";
import type { Core } from "../core/core";
import { onLeave } from "../core/leave";
import { createDictation, type Dictation, type Recorder, type Speech, type VoiceProblem } from "./dictation";

const LEVEL_MS = 90;
const MAX_SECONDS = 600;

/** The recognizer reports loudness from -2 to 10; anything below 0 can't be heard. */
const fromRms = (v: number) => Math.min(1, Math.max(0, v / 9));
/** The recorder reports decibels below full scale. */
const fromDb = (v: number | undefined) => (v === undefined ? 0 : Math.min(1, Math.max(0, (v + 50) / 45)));

let subscriptions: Array<{ remove(): void }> = [];
const unsubscribe = () => {
  subscriptions.forEach((s) => s.remove());
  subscriptions = [];
};

export const expoSpeech: Speech = {
  available() {
    try {
      return Recognition.isRecognitionAvailable();
    } catch {
      return false;
    }
  },
  request: async () => (await Recognition.requestPermissionsAsync()).granted,
  start(on, hints) {
    unsubscribe();
    let problem: VoiceProblem | undefined;
    subscriptions = [
      Recognition.addListener("result", (e) => on.text(e.results[0]?.transcript ?? "", e.isFinal)),
      Recognition.addListener("volumechange", (e) => on.level(fromRms(e.value))),
      Recognition.addListener("error", (e) => {
        problem = e.error === "no-speech" || e.error === "speech-timeout" || e.error === "aborted" ? "silence" : "broken";
        if (problem === "broken") console.warn("speech recognition", e.error);
      }),
      Recognition.addListener("end", () => {
        unsubscribe();
        on.end(problem);
      }),
    ];
    Recognition.start({ lang: "en-US", interimResults: true, continuous: true, addsPunctuation: true, maxAlternatives: 1, contextualStrings: hints, volumeChangeEventOptions: { enabled: true, intervalMillis: LEVEL_MS } });
  },
  stop: () => Recognition.stop(),
  abort() {
    unsubscribe();
    Recognition.abort();
  },
};

const PRESET = RecordingPresets.HIGH_QUALITY;
const OPTIONS = { ...PRESET, ...PRESET.android, isMeteringEnabled: true, numberOfChannels: 1, bitRate: 64_000 };

/** Expo's own hook ends a recording when its page closes. This one goes on until it is stopped. */
function phoneRecorder(): Recorder {
  let recorder: AudioRecorder | undefined;
  let startedAt = 0;
  let meter: ReturnType<typeof setInterval> | undefined;
  return {
    async request() {
      const { granted } = await requestRecordingPermissionsAsync();
      if (granted) await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      return granted;
    },
    async start(level) {
      const own = new AudioModule.AudioRecorder(OPTIONS);
      try {
        await own.prepareToRecordAsync();
        own.recordForDuration(MAX_SECONDS);
      } catch (e) {
        own.release();
        throw e;
      }
      recorder = own;
      startedAt = Date.now();
      meter = setInterval(() => level(fromDb(own.getStatus().metering)), LEVEL_MS);
    },
    async stop() {
      clearInterval(meter);
      const own = recorder;
      recorder = undefined;
      if (!own) return { uri: null, ms: 0 };
      try {
        await own.stop();
        return { uri: own.uri || null, ms: Date.now() - startedAt };
      } finally {
        own.release();
      }
    },
    read: (uri) => new File(uri).arrayBuffer(),
    discard(uri) {
      try {
        new File(uri).delete();
      } catch {
        /* already gone */
      }
    },
  };
}

let current: { core: Core; dictation: Dictation } | undefined;
/** One for whoever is signed in, not for each page: a recording still has to be written down after its page has closed. */
export function dictationFor(core: Core): Dictation {
  if (current?.core !== core) current = { core, dictation: createDictation({ speech: expoSpeech, recorder: phoneRecorder(), transcribe: (bytes) => core.api().transcribe(bytes, "audio/m4a") }) };
  return current.dictation;
}
onLeave(() => {
  current?.dictation.cancel();
  current = undefined;
});

/** Deletes recordings left behind when the app was ended in the middle of one. */
export function dropRecordings(): void {
  try {
    const dir = new Directory(Paths.cache, "Audio");
    if (dir.exists) dir.delete();
  } catch (e) {
    console.warn("recordings not deleted", e instanceof Error ? e.message : e);
  }
}
