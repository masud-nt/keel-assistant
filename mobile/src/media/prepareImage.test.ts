import { prepareImage, type Resizer } from "./prepareImage";

function fakeResizer() {
  const calls: Array<{ uri: string; width: number; height: number; quality: number }> = [];
  const r: Resizer = async (uri, size, quality) => {
    calls.push({ uri, ...size, quality });
    return { uri: `${uri}#${size.width}x${size.height}`, width: size.width, height: size.height };
  };
  return { r, calls };
}

describe("prepareImage", () => {
  it("4000x3000 → main 2048x1536, thumb long edge 320", async () => {
    const { r, calls } = fakeResizer();
    const out = await prepareImage("file:///a.jpg", 4000, 3000, r);
    expect(out.main).toMatchObject({ width: 2048, height: 1536, mime: "image/jpeg" });
    expect(out.thumb).toMatchObject({ width: 320, height: 240, mime: "image/jpeg" });
    expect(calls.map((c) => c.quality)).toEqual([0.8, 0.7]);
  });

  it("portrait 3000x4000 → main 1536x2048", async () => {
    const { r } = fakeResizer();
    const out = await prepareImage("file:///p.jpg", 3000, 4000, r);
    expect(out.main).toMatchObject({ width: 1536, height: 2048 });
    expect(out.thumb).toMatchObject({ width: 240, height: 320 });
  });

  it("1000x800 → main keeps its size (never upscales)", async () => {
    const { r } = fakeResizer();
    const out = await prepareImage("file:///s.jpg", 1000, 800, r);
    expect(out.main).toMatchObject({ width: 1000, height: 800 });
  });
});
