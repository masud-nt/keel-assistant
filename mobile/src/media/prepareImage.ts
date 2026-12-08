export const MAIN_EDGE = 2048;
export const THUMB_EDGE = 320;

export type Prepared = { uri: string; width: number; height: number; mime: "image/jpeg" };
/** Resizes `uri` to exactly `size` and saves as JPEG at `quality`. */
export type Resizer = (uri: string, size: { width: number; height: number }, quality: number) => Promise<{ uri: string; width: number; height: number }>;

function fit(w: number, h: number, edge: number) {
  const scale = Math.min(1, edge / Math.max(w, h));
  return { width: Math.round(w * scale), height: Math.round(h * scale) };
}

export async function prepareImage(uri: string, w: number, h: number, resize: Resizer): Promise<{ main: Prepared; thumb: Prepared }> {
  const main = await resize(uri, fit(w, h, MAIN_EDGE), 0.8);
  const thumb = await resize(uri, fit(w, h, THUMB_EDGE), 0.7);
  return { main: { ...main, mime: "image/jpeg" }, thumb: { ...thumb, mime: "image/jpeg" } };
}
