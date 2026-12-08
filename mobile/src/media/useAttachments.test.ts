import { renderHook, act } from "@testing-library/react-native";
import { useAttachments, type Picked } from "./useAttachments";

const picked = (n: number): Picked => ({ uri: `file:///${n}.jpg`, width: 4000, height: 3000 });
const prep = async (uri: string) => ({
  main: { uri: `${uri}.main`, width: 2048, height: 1536, mime: "image/jpeg" as const },
  thumb: { uri: `${uri}.thumb`, width: 320, height: 240, mime: "image/jpeg" as const },
});
const read = async (uri: string) => new TextEncoder().encode(uri).buffer as ArrayBuffer;

describe("useAttachments", () => {
  it("uploadAll uploads main then thumb_of main.key and returns attachments with thumb_key", async () => {
    const upload = jest.fn(async (_b: ArrayBuffer, mime: string, thumbOf?: string) => ({ key: thumbOf ? `${thumbOf}.thumb.jpg` : "me/2026/12/u1.jpg", bytes: 10, mime }));
    const { result } = await renderHook(() => useAttachments({ upload } as never, { prepare: prep, read }));
    await act(async () => {
      await result.current.add(picked(1));
    });
    expect(result.current.items).toHaveLength(1);
    let out: unknown;
    await act(async () => {
      out = await result.current.uploadAll();
    });
    expect(upload.mock.calls.map((c) => c[2])).toEqual([undefined, "me/2026/12/u1.jpg"]);
    expect(out).toEqual([{ key: "me/2026/12/u1.jpg", thumb_key: "me/2026/12/u1.jpg.thumb.jpg", mime: "image/jpeg", width: 2048, height: 1536, bytes: 10 }]);
  });

  it("11th item rejected with error", async () => {
    const { result } = await renderHook(() => useAttachments({ upload: jest.fn() } as never, { prepare: prep, read }));
    for (let i = 0; i < 11; i++) {
      await act(async () => {
        await result.current.add(picked(i));
      });
    }
    expect(result.current.items).toHaveLength(10);
    expect(result.current.error).toBe("Up to 10 photos per message");
  });

  it("remove and clear", async () => {
    const { result } = await renderHook(() => useAttachments({ upload: jest.fn() } as never, { prepare: prep, read }));
    await act(async () => {
      await result.current.add(picked(1));
      await result.current.add(picked(2));
    });
    await act(async () => result.current.remove(0));
    expect(result.current.items.map((i) => i.picked.uri)).toEqual(["file:///2.jpg"]);
    await act(async () => result.current.clear());
    expect(result.current.items).toEqual([]);
  });
});
