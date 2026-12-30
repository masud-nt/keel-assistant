import { ApiError } from "../api/http";
import { createDictation, type Heard, type Recorder, type Speech } from "./dictation";

const wait = () => new Promise((r) => setTimeout(r, 0));

function setup(o: { available?: boolean; allowed?: boolean; transcribe?: (b: ArrayBuffer) => Promise<string>; ms?: number } = {}) {
  let heard: Heard | undefined;
  const speech: Speech & { starts: string[][] } = {
    starts: [],
    available: () => o.available ?? true,
    request: async () => o.allowed ?? true,
    start(on, hints) {
      heard = on;
      speech.starts.push(hints);
    },
    stop: jest.fn(),
    abort: jest.fn(),
  };
  const recorder: Recorder = {
    request: async () => o.allowed ?? true,
    start: jest.fn(async () => {}),
    stop: jest.fn(async () => ({ uri: "file://a.m4a", ms: o.ms ?? 4000 })),
    read: async () => new ArrayBuffer(4),
    discard: jest.fn(),
  };
  const transcribe = jest.fn(o.transcribe ?? (async () => "From the server"));
  const d = createDictation({ speech, recorder, transcribe });
  return { d, speech, recorder, transcribe, heard: () => heard!, state: () => d.store.getState() };
}

it("strings together what is heard, with hints for names", async () => {
  const t = setup();
  await t.d.start(["Ventura", "Nadia"]);
  expect(t.state()).toMatchObject({ mode: "listening", text: "" });
  expect(t.speech.starts).toEqual([["Ventura", "Nadia"]]);
  t.heard().text("call", false);
  t.heard().text("call Nadia", false);
  expect(t.state().text).toBe("call Nadia");
  t.heard().text("Call Nadia.", true);
  t.heard().text("then send", false);
  expect(t.state().text).toBe("Call Nadia. then send");
  const text = t.d.stop();
  expect(t.speech.stop).toHaveBeenCalled();
  t.heard().text("Then send the invoice.", true);
  t.heard().end();
  await expect(text).resolves.toEqual({ text: "Call Nadia. Then send the invoice." });
  expect(t.state()).toMatchObject({ mode: "idle", text: "" });
});
it("keeps listening through pauses, but not forever", async () => {
  const t = setup();
  await t.d.start();
  t.heard().text("One", true);
  t.heard().end();
  expect(t.speech.starts).toHaveLength(2);
  expect(t.state()).toMatchObject({ mode: "listening", text: "One" });
  // Nothing more was said, so it stops and leaves the words to be used.
  t.heard().end("silence");
  expect(t.speech.starts).toHaveLength(2);
  expect(t.state()).toMatchObject({ mode: "paused", text: "One", problem: undefined });
  await expect(t.d.stop()).resolves.toEqual({ text: "One" });
});
it("says so when someone stops it before anything was heard", async () => {
  const t = setup();
  await t.d.start();
  const stopped = t.d.stop();
  t.heard().end();
  expect(await stopped).toEqual({ text: "", problem: "silence" });
  expect(t.state()).toMatchObject({ mode: "idle", problem: "silence" });
});
it("says so when nothing was heard at all", async () => {
  const t = setup();
  await t.d.start();
  t.heard().end("silence");
  expect(t.state()).toMatchObject({ mode: "idle", problem: "silence" });
});
it("needs the microphone", async () => {
  const t = setup({ allowed: false });
  await t.d.start();
  expect(t.state()).toMatchObject({ mode: "idle", problem: "permission" });
});
it("records and asks the server where the phone can't listen", async () => {
  const t = setup({ available: false });
  await t.d.start();
  expect(t.state().mode).toBe("recording");
  const text = t.d.stop();
  await wait();
  await expect(text).resolves.toEqual({ text: "From the server" });
  expect(t.recorder.discard).toHaveBeenCalledWith("file://a.m4a");
  expect(t.state()).toMatchObject({ mode: "idle", problem: undefined });
});
it("falls back to recording when the phone's own service refuses to start", async () => {
  const t = setup();
  await t.d.start();
  t.heard().end("broken");
  await wait();
  expect(t.state().mode).toBe("recording");
});
it("keeps a recording that couldn't be written out, so nobody has to say it again", async () => {
  let online = false;
  const t = setup({ available: false, transcribe: async () => (online ? "Pay the supplier" : Promise.reject(new Error("offline"))) });
  await t.d.start();
  await expect(t.d.stop()).resolves.toEqual({ text: "", problem: "server" });
  expect(t.state()).toMatchObject({ mode: "kept", problem: "server" });
  expect(t.recorder.discard).not.toHaveBeenCalled();
  await expect(t.d.stop()).resolves.toEqual({ text: "", problem: "server" });
  online = true;
  await expect(t.d.stop()).resolves.toEqual({ text: "Pay the supplier" });
  expect(t.state()).toMatchObject({ mode: "idle", problem: undefined });
  expect(t.recorder.stop).toHaveBeenCalledTimes(1);
  expect(t.recorder.discard).toHaveBeenCalledWith("file://a.m4a");
});
it("throws a kept recording away when asked to", async () => {
  const t = setup({ available: false, transcribe: () => Promise.reject(new Error("offline")) });
  await t.d.start();
  await t.d.stop();
  t.d.cancel();
  expect(t.state().mode).toBe("idle");
  expect(t.recorder.discard).toHaveBeenCalledWith("file://a.m4a");
});
it("ignores what comes back after it was called off", async () => {
  let answer: (text: string) => void = () => {};
  const t = setup({ available: false, transcribe: () => new Promise((done) => (answer = done)) });
  await t.d.start();
  const stopped = t.d.stop();
  await wait();
  expect(t.state().mode).toBe("reading");
  t.d.cancel();
  answer("Too late");
  await expect(stopped).resolves.toEqual({ text: "" });
  expect(t.state()).toMatchObject({ mode: "idle", text: "" });
  expect(t.recorder.discard).toHaveBeenCalledTimes(1);
});
it("never leaves the file of an empty recording behind", async () => {
  const short = setup({ available: false, ms: 300 });
  await short.d.start();
  await expect(short.d.stop()).resolves.toEqual({ text: "", problem: "silence" });
  expect(short.transcribe).not.toHaveBeenCalled();
  expect(short.recorder.discard).toHaveBeenCalled();
  const quiet = setup({ available: false, transcribe: async () => " " });
  await quiet.d.start();
  await expect(quiet.d.stop()).resolves.toEqual({ text: "", problem: "silence" });
  expect(quiet.recorder.discard).toHaveBeenCalled();
});
it("can be called off at any point", async () => {
  const t = setup();
  await t.d.start();
  t.heard().text("never mind", false);
  t.d.cancel();
  expect(t.speech.abort).toHaveBeenCalled();
  expect(t.state()).toMatchObject({ mode: "idle", text: "" });
  // The service reports its end late; nothing starts again.
  t.heard().end();
  expect(t.speech.starts).toHaveLength(1);

  const r = setup({ available: false });
  const starting = r.d.start();
  r.d.cancel();
  await starting;
  await wait();
  expect(r.state().mode).toBe("idle");
  expect(r.transcribe).not.toHaveBeenCalled();
});
it("doesn't keep a recording the server heard nothing in", async () => {
  const t = setup({ available: false, transcribe: () => Promise.reject(new ApiError(422, "no_speech")) });
  await t.d.start();
  await expect(t.d.stop()).resolves.toEqual({ text: "", problem: "silence" });
  expect(t.state().mode).toBe("idle");
  expect(t.recorder.discard).toHaveBeenCalledWith("file://a.m4a");
});
it("hands over what was said when the page closes", async () => {
  const t = setup();
  await t.d.start();
  t.heard().text("call Nadia", false);
  const said = t.d.leave();
  t.heard().text("Call Nadia tomorrow.", true);
  t.heard().end();
  await expect(said).resolves.toBe("Call Nadia tomorrow.");
  expect(t.state().mode).toBe("idle");

  const r = setup({ available: false });
  await r.d.start();
  await expect(r.d.leave()).resolves.toBe("From the server");
});
it("closing the page ends what has hardly begun, and leaves a recording that waits", async () => {
  const starting = setup({ available: false });
  void starting.d.start();
  await expect(starting.d.leave()).resolves.toBe("");
  await wait();
  expect(starting.state().mode).toBe("idle");

  const r = setup({ available: false, transcribe: () => Promise.reject(new Error("offline")) });
  await r.d.start();
  await r.d.stop();
  await expect(r.d.leave()).resolves.toBe("");
  expect(r.state().mode).toBe("kept");
  expect(r.transcribe).toHaveBeenCalledTimes(1);
});
it("says nothing more once it has been called off while waiting for the last words", async () => {
  jest.useFakeTimers();
  const t = setup();
  await t.d.start();
  t.heard().text("never mind", false);
  const stopped = t.d.stop();
  t.d.cancel();
  await jest.advanceTimersByTimeAsync(3000);
  await expect(stopped).resolves.toEqual({ text: "" });
  expect(t.state()).toMatchObject({ mode: "idle", problem: undefined });
  jest.useRealTimers();
});
