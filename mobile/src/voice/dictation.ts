import { createStore } from "zustand/vanilla";
import { ApiError } from "../api/http";

export type VoiceProblem = "permission" | "silence" | "server" | "broken";

export type Heard = {
  /** The current sentence so far. `final` means it won't change any more. */
  text(t: string, final: boolean): void;
  /** Loudness, 0 to 1. */
  level(v: number): void;
  end(problem?: VoiceProblem): void;
};
/** The phone's own speech recognition. */
export type Speech = {
  available(): boolean;
  request(): Promise<boolean>;
  start(on: Heard, hints: string[]): void;
  /** Finishes the sentence, then ends. */
  stop(): void;
  abort(): void;
};
/** Plain recording, for phones without recognition. The server writes it out. */
export type Recorder = {
  request(): Promise<boolean>;
  start(level: (v: number) => void): Promise<void>;
  stop(): Promise<{ uri: string | null; ms: number }>;
  read(uri: string): Promise<ArrayBuffer>;
  discard(uri: string): void;
};

export type DictationState = {
  /** "paused": it stopped by itself and the words are still there. "kept": a recording waits for another try at writing it down. */
  mode: "idle" | "starting" | "listening" | "recording" | "reading" | "paused" | "kept";
  text: string;
  level: number;
  problem?: VoiceProblem;
};
/** What someone said, or why there is nothing. Neither, when it was called off. */
export type Said = { text: string; problem?: VoiceProblem };

const MIN_MS = 700;
/** How long to wait for the last words after stopping. */
const LAST_WORDS_MS = 1500;
/** The server got the recording and can't make words of it. Another try wouldn't change that. */
const useless = (e: unknown) => e instanceof ApiError && [400, 413, 415, 422].includes(e.status);
const QUIET: DictationState = { mode: "idle", text: "", level: 0, problem: undefined };

/** Turns speech into text, whichever way this phone can. */
export function createDictation({ speech, recorder, transcribe }: { speech: Speech; recorder: Recorder; transcribe(bytes: ArrayBuffer): Promise<string> }) {
  const store = createStore<DictationState>(() => QUIET);
  const set = (s: Partial<DictationState>) => store.setState(s);
  const mode = () => store.getState().mode;

  /** Raised by every start and cancel, so late answers from an earlier session are ignored. */
  let session = 0;
  let settled = "";
  let onEnd: (() => void) | undefined;
  /** The recording being written down. It stays until that has worked. */
  let kept: string | undefined;
  function letGo(): void {
    if (kept) recorder.discard(kept);
    kept = undefined;
  }

  function listen(hints: string[]): void {
    const own = ++session;
    let anything = false;
    speech.start(
      {
        text(t, final) {
          if (own !== session) return;
          anything ||= !!t.trim();
          const text = [settled, t.trim()].filter(Boolean).join(" ");
          if (final) settled = text;
          set({ text });
        },
        level: (level) => own === session && set({ level }),
        end(problem) {
          if (own !== session) return;
          settled = store.getState().text;
          if (onEnd) return onEnd();
          if (mode() !== "listening") return;
          // Recognition services stop at every longer pause. Whoever is still talking shouldn't notice.
          if (anything) listen(hints);
          else if (settled) set({ mode: "paused", level: 0 });
          else if (problem && problem !== "silence") void record();
          else set({ ...QUIET, problem: "silence" });
        },
      },
      hints,
    );
    set({ mode: "listening", problem: undefined });
  }

  async function record(): Promise<void> {
    const own = ++session;
    set({ mode: "starting", level: 0 });
    try {
      if (!(await recorder.request())) return void (own === session && set({ ...QUIET, problem: "permission" }));
      if (own !== session) return;
      await recorder.start((level) => own === session && set({ level }));
    } catch (e) {
      console.warn("recording failed", e instanceof Error ? e.message : e);
      if (own === session) set({ ...QUIET, problem: "broken" });
      return;
    }
    if (own === session) set({ mode: "recording" });
    else await drop();
  }
  async function drop(): Promise<void> {
    const { uri } = await recorder.stop().catch(() => ({ uri: null }));
    if (uri) recorder.discard(uri);
  }

  async function finishRecording(): Promise<Said> {
    const own = session;
    set({ mode: "reading", level: 0 });
    const { uri, ms } = await recorder.stop().catch(() => ({ uri: null, ms: 0 }));
    kept = uri ?? undefined;
    if (own === session && kept && ms >= MIN_MS) return write(kept);
    letGo();
    return own === session ? finish("") : { text: "" };
  }
  async function write(uri: string): Promise<Said> {
    const own = session;
    set({ mode: "reading", level: 0, problem: undefined });
    let text = "";
    try {
      text = (await transcribe(await recorder.read(uri))).trim();
    } catch (e) {
      if (own !== session) return { text: "" };
      if (!useless(e)) {
        set({ ...QUIET, mode: "kept", problem: "server" });
        return { text: "", problem: "server" };
      }
    }
    if (own !== session) return { text: "" };
    letGo();
    return finish(text);
  }
  function finish(text: string): Said {
    const problem = text.trim() ? undefined : "silence";
    set({ ...QUIET, problem });
    return { text, problem };
  }

  /** Ends the session and gives everything that was said. Tries again when a recording was kept. */
  async function stop(): Promise<Said> {
    if (mode() === "recording") return finishRecording();
    if (mode() === "kept" && kept) return write(kept);
    if (mode() !== "listening" && mode() !== "paused") return { text: "" };
    const own = session;
    if (mode() === "listening") {
      await new Promise<void>((done) => {
        const timer = setTimeout(done, LAST_WORDS_MS);
        onEnd = () => {
          clearTimeout(timer);
          done();
        };
        speech.stop();
      });
      if (own !== session) return { text: "" };
      onEnd = undefined;
    }
    session++;
    return finish(store.getState().text);
  }

  function cancel(): void {
    const was = mode();
    session++;
    onEnd = undefined;
    letGo();
    set(QUIET);
    if (was === "listening") speech.abort();
    if (was === "recording") void drop();
  }

  return {
    store,
    /** `hints` are names worth listening for. */
    async start(hints: string[] = []): Promise<void> {
      if (mode() !== "idle" && mode() !== "paused") return;
      const own = ++session;
      settled = "";
      set({ ...QUIET, mode: "starting" });
      if (!speech.available()) return record();
      const allowed = await speech.request().catch(() => false);
      if (own !== session) return;
      if (allowed) listen(hints);
      else set({ ...QUIET, problem: "permission" });
    },

    stop,
    /** Throws away what was said. */
    cancel,

    /** The page closes. What was said so far is still handed over, once it is written down. */
    async leave(): Promise<string> {
      if (mode() === "starting") cancel();
      return mode() === "kept" ? "" : (await stop()).text;
    },
  };
}
export type Dictation = ReturnType<typeof createDictation>;
