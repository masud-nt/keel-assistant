import { useCallback, useState } from "react";
import type { Api, Attachment } from "../api/client";
import type { Prepared } from "./prepareImage";

export const MAX_ATTACHMENTS = 10;
export type Picked = { uri: string; width: number; height: number };
type Deps = {
  prepare(uri: string, w: number, h: number): Promise<{ main: Prepared; thumb: Prepared }>;
  read(uri: string): Promise<ArrayBuffer>;
};
export type PendingImage = { picked: Picked; main: Prepared; thumb: Prepared };

export function useAttachments(api: Pick<Api, "upload"> | null, deps: Deps) {
  const [items, setItems] = useState<PendingImage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = useCallback(
    async (p: Picked) => {
      setError(null);
      let full = false;
      setItems((xs) => {
        full = xs.length >= MAX_ATTACHMENTS;
        return xs;
      });
      if (full) {
        setError("Up to 10 photos per message");
        return;
      }
      const prepared = await deps.prepare(p.uri, p.width, p.height);
      setItems((xs) => {
        if (xs.length >= MAX_ATTACHMENTS) {
          setError("Up to 10 photos per message");
          return xs;
        }
        return [...xs, { picked: p, ...prepared }];
      });
    },
    [deps],
  );

  const remove = useCallback((i: number) => setItems((xs) => xs.filter((_, j) => j !== i)), []);
  const clear = useCallback(() => setItems([]), []);

  const uploadAll = useCallback(async (): Promise<Attachment[]> => {
    if (!api) throw new Error("not configured");
    setBusy(true);
    try {
      const out: Attachment[] = [];
      for (const it of items) {
        const main = await api.upload(await deps.read(it.main.uri), it.main.mime);
        const thumb = await api.upload(await deps.read(it.thumb.uri), it.thumb.mime, main.key);
        out.push({ key: main.key, thumb_key: thumb.key, mime: main.mime, width: it.main.width, height: it.main.height, bytes: main.bytes });
      }
      return out;
    } finally {
      setBusy(false);
    }
  }, [api, items, deps]);

  return { items, add, remove, clear, uploadAll, busy, error, setError };
}
