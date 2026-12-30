import { ImageManipulator } from "expo-image-manipulator";
import { clearSharedPayloads, getResolvedSharedPayloadsAsync, getSharedPayloads, type SharePayload } from "expo-sharing";
import { showToast } from "../ui/overlay";
import { addPhotos, addText } from "./compose";

type Shared = SharePayload & { contentUri?: string | null };
type Deps = { read(): Promise<Shared[]>; clear(): void; sizeOf(uri: string): Promise<{ width: number; height: number }>; say(text: string): void };

const words = (p: Shared) => p.shareType === "text" || p.shareType === "url";
const phone: Deps = {
  // Only files have to be looked up. Doing it for a link would mean visiting it.
  read: async () => (getSharedPayloads().every(words) ? getSharedPayloads() : getResolvedSharedPayloadsAsync()),
  clear: clearSharedPayloads,
  sizeOf: (uri) => ImageManipulator.manipulate(uri).renderAsync(),
  say: showToast,
};

/** Puts what another app handed over into the message being written, so something can be said about it before it is sent. */
export async function takeShared({ read, clear, sizeOf, say }: Deps = phone): Promise<void> {
  try {
    const shared = await read();
    if (!shared.filter(words).map((p) => addText(p.value)).every(Boolean)) say("That was too long, so only the start is kept");
    const pictures = shared.filter((p) => p.shareType === "image" && p.contentUri).map((p) => p.contentUri!);
    await addPhotos(await Promise.all(pictures.map(async (uri) => ({ uri, ...(await sizeOf(uri).then(({ width, height }) => ({ width, height }))) }))));
    if (shared.length && !shared.some((p) => words(p) || p.shareType === "image")) say("Keel can take text and pictures, not this kind of file");
  } catch (e) {
    console.warn("share not taken", e instanceof Error ? e.message : e);
    say("That couldn't be added");
  } finally {
    // Otherwise it is offered again every time the app opens. Not any earlier: this also deletes the copies of the files.
    clear();
  }
}
