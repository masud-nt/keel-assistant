import { renderHook, act } from "@testing-library/react-native";
import { useVoice, type SpeechAdapter, type RecorderAdapter } from "./useVoice";
import { ApiError } from "../api/client";

function fakeSpeech(granted = true) {
  let listener: ((t: string, final: boolean) => void) | null = null;
  const s: SpeechAdapter & { emit(t: string, f: boolean): void; started: number; stopped: number } = {
    started: 0,
    stopped: 0,
    request: jest.fn(async () => granted),
    start: jest.fn(() => void s.started++),
    stop: jest.fn(() => void s.stopped++),
    setListener: (fn) => void (listener = fn),
    emit: (t, f) => listener?.(t, f),
  };
  return s;
}
function fakeRecorder(durationMs: number, granted = true) {
  const r: RecorderAdapter = {
    request: jest.fn(async () => granted),
    start: jest.fn(async () => {}),
    stop: jest.fn(async () => ({ uri: "file:///rec.m4a", durationMs })),
    read: jest.fn(async () => new ArrayBuffer(8)),
    discard: jest.fn(async () => {}),
  };
  return r;
}

describe("useVoice", () => {
  it("tap starts and stops dictation, forwards transcripts", async () => {
    const speech = fakeSpeech();
    const onText = jest.fn();
    const api = { transcribe: jest.fn() };
    const { result } = await renderHook(() => useVoice({ api: api as never, onText, speech, recorder: fakeRecorder(0) }));
    await act(async () => {
      await result.current.tap();
    });
    expect(result.current.mode).toBe("dictating");
    expect(speech.start).toHaveBeenCalled();
    await act(async () => speech.emit("call the", false));
    expect(onText).toHaveBeenLastCalledWith("call the");
    await act(async () => {
      await result.current.tap();
    });
    expect(speech.stop).toHaveBeenCalled();
    expect(result.current.mode).toBe("idle");
  });

  it("a final result ends dictation and forwards the final text", async () => {
    const speech = fakeSpeech();
    const onText = jest.fn();
    const { result } = await renderHook(() => useVoice({ api: { transcribe: jest.fn() } as never, onText, speech, recorder: fakeRecorder(0) }));
    await act(async () => {
      await result.current.tap();
    });
    await act(async () => speech.emit("call the supplier", true));
    expect(onText).toHaveBeenLastCalledWith("call the supplier");
    expect(result.current.mode).toBe("idle");
  });

  it("hold < 1s → no transcribe call, error Hold longer to record", async () => {
    const api = { transcribe: jest.fn() };
    const rec = fakeRecorder(400);
    const { result } = await renderHook(() => useVoice({ api: api as never, onText: jest.fn(), speech: fakeSpeech(), recorder: rec }));
    await act(async () => {
      await result.current.holdStart();
    });
    expect(result.current.mode).toBe("recording");
    await act(async () => {
      await result.current.holdEnd();
    });
    expect(api.transcribe).not.toHaveBeenCalled();
    expect(rec.discard).toHaveBeenCalled();
    expect(result.current.error).toBe("Hold longer to record");
    expect(result.current.mode).toBe("idle");
  });

  it("hold 5s → transcribe called with audio/m4a, onText receives text, file discarded", async () => {
    const api = { transcribe: jest.fn(async () => "met the CEO, roadmap due Friday") };
    const onText = jest.fn();
    const rec = fakeRecorder(5000);
    const { result } = await renderHook(() => useVoice({ api: api as never, onText, speech: fakeSpeech(), recorder: rec }));
    await act(async () => {
      await result.current.holdStart();
    });
    await act(async () => {
      await result.current.holdEnd();
    });
    expect(api.transcribe).toHaveBeenCalledWith(expect.any(ArrayBuffer), "audio/m4a");
    expect(onText).toHaveBeenCalledWith("met the CEO, roadmap due Friday");
    expect(rec.discard).toHaveBeenCalledWith("file:///rec.m4a");
    expect(result.current.mode).toBe("idle");
  });

  it("permission denied → error, no recording", async () => {
    const rec = fakeRecorder(5000, false);
    const { result } = await renderHook(() => useVoice({ api: { transcribe: jest.fn() } as never, onText: jest.fn(), speech: fakeSpeech(), recorder: rec }));
    await act(async () => {
      await result.current.holdStart();
    });
    expect(rec.start).not.toHaveBeenCalled();
    expect(result.current.error).toBe("Microphone permission needed");
    expect(result.current.mode).toBe("idle");
  });

  it("transcribe 422 → error Didn't catch that", async () => {
    const api = { transcribe: jest.fn(async () => Promise.reject(new ApiError(422, "no_speech"))) };
    const { result } = await renderHook(() => useVoice({ api: api as never, onText: jest.fn(), speech: fakeSpeech(), recorder: fakeRecorder(3000) }));
    await act(async () => {
      await result.current.holdStart();
    });
    await act(async () => {
      await result.current.holdEnd();
    });
    expect(result.current.error).toBe("Didn't catch that");
  });
});

describe("useVoice review fixes", () => {
  it("release before recording actually started → recording is discarded, never left running", async () => {
    let resolveStart!: () => void;
    const rec = fakeRecorder(5000);
    rec.start = jest.fn(() => new Promise<void>((r) => (resolveStart = r)));
    const api = { transcribe: jest.fn() };
    const { result } = await renderHook(() => useVoice({ api: api as never, onText: jest.fn(), speech: fakeSpeech(), recorder: rec }));
    let started!: Promise<void>;
    await act(async () => {
      started = result.current.holdStart();
    });
    await act(async () => {
      await result.current.holdEnd(); // finger lifted while start() is still pending
    });
    await act(async () => {
      resolveStart();
      await started;
    });
    expect(rec.stop).toHaveBeenCalled();
    expect(rec.discard).toHaveBeenCalled();
    expect(api.transcribe).not.toHaveBeenCalled();
    expect(result.current.mode).toBe("idle");
  });

  it("holdEnd without a hold is a no-op (a plain tap release)", async () => {
    const rec = fakeRecorder(5000);
    const { result } = await renderHook(() => useVoice({ api: { transcribe: jest.fn() } as never, onText: jest.fn(), speech: fakeSpeech(), recorder: rec }));
    await act(async () => {
      await result.current.holdEnd();
    });
    expect(rec.stop).not.toHaveBeenCalled();
    expect(result.current.error).toBeNull();
  });
});
