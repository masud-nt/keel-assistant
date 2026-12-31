import { AppState } from "react-native";
import { AudioModule, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, type AudioRecorder } from "expo-audio";
import { Directory, File, Paths } from "expo-file-system";
import { ExpoSpeechRecognitionModule as Recognition } from "expo-speech-recognition";
import * as Speaker from "expo-speech";
import { useCompose } from "../assistant/compose";
import { hintsFrom, threadFor } from "../assistant/talk";
import type { Core } from "../core/core";
import { onLeave } from "../core/leave";
import { plainText } from "../util/text";
import { createConversation, type Conversation } from "./conversation";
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
const plainly = (text: string) => new Promise<void>((resolve) => Speaker.speak(plainText(text), { language: "en-US", rate: 1, onDone: () => resolve(), onStopped: () => resolve(), onError: () => resolve() }));

let talking: { core: Core; conversation: Conversation } | undefined;
/** Talking back and forth, for whoever is signed in. */
export function conversationFor(core: Core): Conversation {
  if (talking?.core !== core) {
    const { data, assistant } = core;
    talking = {
      core,
      conversation: createConversation({
        dictation: dictationFor(core),
        hints: () => hintsFrom(data),
        pauseMs: () => data.get().prefs.pause * 1000,
        async send(text) {
          const { focusId, threadId: open } = useCompose.getState();
          const threadId = threadFor(assistant, open, text);
          const before = new Set(data.get().messages.keys());
          await assistant.send({ text, focusId, threadId });
          const answer = [...data.get().messages.values()].filter((m) => m.role === "assistant" && m.thread === threadId && !before.has(m.id)).at(-1);
          return answer && (answer.content || "Done.");
        },
        speak: async (text) => (data.get().prefs.aloud ? plainly(text) : undefined),
        hush: () => void Speaker.stop(),
      }),
    };
  }
  return talking.conversation;
}
// Nobody expects the microphone to stay on once they have left.
AppState.addEventListener("change", (state) => state === "background" && talking?.conversation.stop());

onLeave(() => {
  talking?.conversation.stop();
  talking = undefined;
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
