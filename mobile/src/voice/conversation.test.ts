import { createStore } from "zustand/vanilla";
import { createConversation } from "./conversation";
import type { Dictation, DictationState } from "./dictation";

function setup(answers: Array<string | undefined>, pause = 2000) {
  const store = createStore<DictationState>(() => ({ mode: "idle", text: "", level: 0 }));
  const starts = { n: 0 };
  const dictation = {
    store,
    start: async () => { starts.n++; store.setState({ mode: "listening", text: "", level: 0, problem: undefined }); },
    stop: async () => { const { text } = store.getState(); store.setState({ mode: "idle", text: "", level: 0 }); return { text }; },
    cancel: () => store.setState({ mode: "idle", text: "", level: 0 }),
  } as unknown as Dictation;
  const [sent, spoken]: [string[], string[]] = [[], []];
  const talk = createConversation({ dictation, hints: () => [], pauseMs: () => pause, send: async (t) => { sent.push(t); return answers.shift(); }, speak: async (t) => void spoken.push(t), hush: () => {} });
  const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms);
  return { talk, store, sent, spoken, starts, pass, say: (text: string) => store.setState({ text }), phase: () => talk.store.getState().phase };
}
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it("sends at a pause, says the answer, and listens again", async () => {
  const t = setup(["Noted.", "Fine."]);
  t.talk.start();
  await t.pass(400);
  t.say("call Karim");
  await t.pass(1000);
  t.say("call Karim tomorrow");
  await t.pass(1800);
  expect(t.sent).toEqual([]);
  await t.pass(600);
  expect(t.sent).toEqual(["call Karim tomorrow"]);
  expect(t.spoken).toEqual(["Noted."]);
  expect(t.phase()).toBe("listening");
  t.talk.stop();
  expect(t.phase()).toBe("off");
});
it("the pause is as long as someone likes, and the arrow doesn't wait for it", async () => {
  const t = setup(["a", "b"], 5000);
  t.talk.start();
  await t.pass(200);
  t.say("one");
  await t.pass(4000);
  expect(t.sent).toEqual([]);
  t.talk.now();
  await t.pass(400);
  expect(t.sent).toEqual(["one"]);
  t.talk.stop();
});
it("waits while someone thinks, also when recognition gives up, but not for ever", async () => {
  const t = setup([]);
  t.talk.start();
  await t.pass(5000);
  t.store.setState({ mode: "idle", problem: "silence" });
  await t.pass(400);
  expect([t.phase(), t.starts.n]).toEqual(["listening", 2]);
  await t.pass(31_000);
  expect(t.phase()).toBe("off");
  expect(t.sent).toEqual([]);
});
it("ends when nothing can be answered, and without a microphone", async () => {
  const t = setup([undefined]);
  t.talk.start();
  await t.pass(200);
  t.say("hello");
  await t.pass(2600);
  expect(t.phase()).toBe("off");
  t.talk.start();
  await t.pass(200);
  t.store.setState({ mode: "idle", problem: "permission" });
  await t.pass(400);
  expect(t.phase()).toBe("off");
});
it("nothing is sent after it was stopped", async () => {
  const t = setup(["x"]);
  t.talk.start();
  await t.pass(200);
  t.say("never mind");
  t.talk.stop();
  await t.pass(5000);
  expect(t.sent).toEqual([]);
});
it("a recording that couldn't be written down is kept, and noise doesn't go on for ever", async () => {
  const t = setup([]);
  const cancel = jest.spyOn((t as unknown as { store: unknown }) && t.store, "setState");
  t.talk.start();
  await t.pass(200);
  t.store.setState({ mode: "recording", level: 0.6 });
  await t.pass(400);
  t.store.setState({ level: 0 });
  await t.pass(40_000);
  expect(t.phase()).toBe("off");
  expect(t.sent).toEqual([]);
  cancel.mockRestore();
});
