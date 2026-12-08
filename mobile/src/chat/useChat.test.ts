import { renderHook, act, waitFor } from "@testing-library/react-native";
import { useChat } from "./useChat";
import { ApiError } from "../api/client";

const receipt = { changes: [{ op: "created", entry_id: "e1", kind: "task", title: "t" }], summary: "Saved: 1 task" };
function fakeApi(over: Record<string, unknown> = {}) {
  return {
    messages: jest.fn(async () => []),
    chat: jest.fn(async () => ({ message_id: "u1", reply: "Saved.", receipt, partial: false })),
    undo: jest.fn(async () => ({ reverted: 1 })),
    ...over,
  };
}

describe("useChat", () => {
  it("loads history and pairs assistant receipts with the user message id for undo", async () => {
    const api = fakeApi({
      messages: jest.fn(async () => [
        { id: "u0", role: "user", content: "hi", processed: true, created_at: "1" },
        { id: "a0", role: "assistant", content: "Saved.", receipt, processed: true, created_at: "2" },
      ]),
    });
    const { result } = await renderHook(() => useChat(api as never));
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(result.current.items[1]).toMatchObject({ role: "assistant", undoId: "u0", receipt: { summary: "Saved: 1 task" } });
  });

  it("send appends user then assistant with receipt", async () => {
    const api = fakeApi();
    const { result } = await renderHook(() => useChat(api as never));
    await act(async () => {
      await result.current.send("ship beta");
    });
    expect(result.current.items.map((i) => [i.role, i.content])).toEqual([
      ["user", "ship beta"],
      ["assistant", "Saved."],
    ]);
    expect(result.current.items[1]).toMatchObject({ undoId: "u1", undo: "idle" });
  });

  it("queued result marks the user message queued", async () => {
    const api = fakeApi({ chat: jest.fn(async () => ({ message_id: "u2", queued: true })) });
    const { result } = await renderHook(() => useChat(api as never));
    await act(async () => {
      await result.current.send("x");
    });
    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0]).toMatchObject({ role: "user", status: "queued" });
  });

  it("undo success marks undone; 409 shows Can't undo — changed since", async () => {
    const api = fakeApi();
    const { result } = await renderHook(() => useChat(api as never));
    await act(async () => {
      await result.current.send("a");
    });
    const id = result.current.items[1].id;
    await act(async () => {
      await result.current.undo(id);
    });
    expect(result.current.items[1].undo).toBe("undone");

    api.undo.mockImplementationOnce(async () => {
      throw new ApiError(409, "changed_since");
    });
    await act(async () => {
      await result.current.send("b");
    });
    const id2 = result.current.items[3].id;
    await act(async () => {
      await result.current.undo(id2);
    });
    expect(result.current.items[3]).toMatchObject({ undo: "error", undoError: "Can't undo — changed since" });
  });

  it("send failure surfaces an error and keeps the text as failed", async () => {
    const api = fakeApi({ chat: jest.fn(async () => Promise.reject(new ApiError(401, "unauthorized"))) });
    const { result } = await renderHook(() => useChat(api as never));
    await act(async () => {
      await result.current.send("x");
    });
    expect(result.current.items[0]).toMatchObject({ status: "failed" });
    expect(result.current.error).toBe("Check your token in Settings");
  });
});

describe("useChat send result", () => {
  it("send resolves to 'ok' | 'queued' | 'failed' so callers know whether to clear the composer", async () => {
    const ok = fakeApi();
    const r1 = await renderHook(() => useChat(ok as never));
    let out: unknown;
    await act(async () => {
      out = await r1.result.current.send("a");
    });
    expect(out).toBe("ok");
    const failing = fakeApi({ chat: jest.fn(async () => Promise.reject(new ApiError(500, "internal_error"))) });
    const r2 = await renderHook(() => useChat(failing as never));
    await act(async () => {
      out = await r2.result.current.send("b");
    });
    expect(out).toBe("failed");
  });
});
