import { createStore } from "zustand/vanilla";
import type { Dictation } from "./dictation";

export type Phase = "off" | "listening" | "thinking" | "speaking";

/** Without a word for this long, nobody is there. */
const GONE_MS = 30_000;
const TICK_MS = 200;
/** Louder than this is someone talking, on phones that only record. */
const LOUD = 0.22;

type Options = {
  dictation: Dictation;
  hints(): string[];
  /** How long a pause ends what someone says. */
  pauseMs(): number;
  /** Sends what was said, and gives back the answer once it is there. */
  send(text: string): Promise<string | undefined>;
  /** Reads an answer aloud. Left out when that is switched off. */
  speak(text: string): Promise<void>;
  hush(): void;
};

/** Talking back and forth: listens, sends at a pause, waits for the answer, and listens again. */
export function createConversation(o: Options) {
  const store = createStore<{ phase: Phase }>(() => ({ phase: "off" }));
  const { dictation } = o;
  /** Raised by every start and stop, so an old round can't go on. */
  let round = 0;
  let sendNow = false;

  /** What was said until a pause, or nothing when nobody spoke. */
  function listen(own: number, already = 0): Promise<string | undefined> {
    return new Promise((resolve) => {
      let quiet = 0;
      let waited = already;
      let silent = already;
      let heard = "";
      let loud = false;
      const end = (text: string | undefined) => {
        clearInterval(timer);
        resolve(text);
      };
      void dictation.start(o.hints());
      const timer = setInterval(() => {
        const s = dictation.store.getState();
        if (own !== round) return end(undefined);
        // Without a microphone there is no conversation.
        if (s.problem && s.problem !== "silence") return end(undefined);
        // Recognition gives up after a few silent seconds. Someone may still be thinking.
        if (s.mode === "idle") {
          waited += TICK_MS;
          if (waited >= GONE_MS) return end(undefined);
          return void dictation.start(o.hints());
        }
        if (s.mode !== "listening" && s.mode !== "recording" && s.mode !== "paused") return;
        const talking = s.level > LOUD || s.text !== heard;
        heard = s.text;
        if (s.mode === "recording" && s.level > LOUD) loud = true;
        quiet = talking ? 0 : quiet + TICK_MS;
        const something = !!s.text.trim() || loud;
        silent += TICK_MS;
        waited = something ? 0 : waited + TICK_MS;
        if (something && (sendNow || quiet >= o.pauseMs() || s.mode === "paused")) {
          clearInterval(timer);
          sendNow = false;
          void dictation.stop().then(({ text }) => (text.trim() || own !== round ? resolve(text.trim() || undefined) : dictation.store.getState().mode === "kept" || silent >= GONE_MS ? resolve(undefined) : resolve(listen(own, silent))));
        } else if (waited >= GONE_MS) {
          dictation.cancel();
          end(undefined);
        }
      }, TICK_MS);
    });
  }

  async function run(own: number): Promise<void> {
    while (own === round) {
      store.setState({ phase: "listening" });
      const said = await listen(own);
      if (own !== round || !said) break;
      store.setState({ phase: "thinking" });
      const answer = await o.send(said).catch(() => undefined);
      if (own !== round) return;
      // Something is in the way: no connection, or nothing left for today. The message waits, and the page says why.
      if (answer === undefined) break;
      store.setState({ phase: "speaking" });
      await o.speak(answer).catch(() => {});
    }
    if (own === round) stop();
  }

  function stop(): void {
    round++;
    sendNow = false;
    // A recording that couldn't be written down waits for another try.
    if (!["idle", "kept"].includes(dictation.store.getState().mode)) dictation.cancel();
    o.hush();
    store.setState({ phase: "off" });
  }

  return {
    store,
    start(): void {
      if (store.getState().phase === "off") void run(++round);
    },
    /** Doesn't wait for the pause. */
    now(): void {
      sendNow = true;
    },
    /** Stops the reading aloud, and listens. */
    interrupt: () => o.hush(),
    stop,
  };
}
export type Conversation = ReturnType<typeof createConversation>;
