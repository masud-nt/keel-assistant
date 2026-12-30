import { Directory, File, Paths } from "expo-file-system";
import type { LocalPhoto } from "../data/storage";
import { expoMediaDeps, type Picked } from "./expoMedia";

/** Photos live here until they have been uploaded. The cache folder could be emptied by Android before that. */
const folder = () => {
  const dir = new Directory(Paths.document, "waiting-photos");
  dir.create({ intermediates: true, idempotent: true });
  return dir;
};

/** Makes a photo small enough to send, and keeps it. */
export async function keepPhoto(p: Picked): Promise<LocalPhoto> {
  const { main, thumb } = await expoMediaDeps.prepare(p.uri, p.width, p.height);
  const dir = folder();
  const keep = async (uri: string) => {
    const from = new File(uri);
    const to = new File(dir, from.name);
    await from.move(to);
    return to.uri;
  };
  const [uri, small] = [await keep(main.uri), await keep(thumb.uri)];
  return { uri, thumb: small, width: main.width, height: main.height };
}

/** Deletes every photo but these. */
export function tidyPhotos(needed: LocalPhoto[]): void {
  try {
    const names = new Set(needed.flatMap((p) => [p.uri, p.thumb]).map((uri) => uri.split("/").pop()));
    for (const f of folder().list()) if (f instanceof File && !names.has(f.name)) f.delete();
  } catch (e) {
    console.warn("photos not tidied", e instanceof Error ? e.message : e);
  }
}
