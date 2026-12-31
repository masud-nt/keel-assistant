import { create } from "zustand";
import { cut } from "@pa/shared";
import { onLeave } from "../core/leave";
import type { Data } from "../data/data";
import type { LocalPhoto } from "../data/storage";
import type { Picked } from "../media/expoMedia";
import { keepPhoto } from "../media/photos";
import { showToast } from "../ui/overlay";
import { soon } from "../util/soon";

export const MAX_PHOTOS = 4;
/** The longest message the server takes. */
export const MAX_TEXT = 12_000;

/** What is being written to the assistant. It outlives the screen, so closing it by accident loses nothing. */
type Compose = { text: string; photos: LocalPhoto[]; /** Photos still being prepared. */ preparing: number; focusId?: string; /** The conversation that is open. None is the main one. */ threadId?: string };
export const useCompose = create<Compose>(() => ({ text: "", photos: [], preparing: 0 }));
onLeave(() => useCompose.setState({ text: "", photos: [], preparing: 0, focusId: undefined, threadId: undefined }));

const AFTER_TYPING = 600;
/** Brings back what was being written when the app was closed, and keeps it safe from then on. Returns how to stop. */
export function followDraft(data: Data): () => void {
  if (data.draft) useCompose.setState(data.draft);
  let safe = useCompose.getState();
  const save = () => {
    const now = useCompose.getState();
    if (now.text === safe.text && now.photos === safe.photos) return;
    safe = now;
    data.saveDraft({ text: now.text, photos: now.photos });
  };
  const later = soon(save, AFTER_TYPING);
  // Once it has been sent it mustn't come back.
  const unwatch = useCompose.subscribe((s) => (s.text || s.photos.length ? later.call() : save()));
  return () => {
    unwatch();
    later.stop();
    save();
  };
}

export const setText = (text: string) => useCompose.setState({ text });
/** Adds to what is already written, on a line of its own. Returns whether all of it fitted. */
export function addText(text: string): boolean {
  const whole = [useCompose.getState().text.trimEnd(), text.trim()].filter(Boolean).join("\n");
  setText(cut(whole, MAX_TEXT));
  return whole.length <= MAX_TEXT;
}
export const setFocus = (focusId: string | undefined) => useCompose.setState({ focusId });
export const openThread = (threadId: string | undefined) => useCompose.setState({ threadId });
export const removePhoto = (uri: string) => useCompose.setState((s) => ({ photos: s.photos.filter((p) => p.uri !== uri) }));
/** Hands over what was written and starts a new page. What it is about stays the same. */
export function takeCompose(): Pick<Compose, "text" | "photos" | "focusId" | "threadId"> {
  const { text, photos, focusId, threadId } = useCompose.getState();
  useCompose.setState({ text: "", photos: [] });
  return { text, photos, focusId, threadId };
}

export async function addPhotos(picked: Picked[]): Promise<void> {
  const room = MAX_PHOTOS - useCompose.getState().photos.length - useCompose.getState().preparing;
  const taken = picked.slice(0, Math.max(0, room));
  if (picked.length > taken.length) showToast(`Up to ${MAX_PHOTOS} photos at a time`);
  useCompose.setState((s) => ({ preparing: s.preparing + taken.length }));
  for (const p of taken) {
    const kept = await keepPhoto(p).catch((e) => {
      console.warn("photo not added", e instanceof Error ? e.message : e);
      showToast("That photo couldn't be read");
      return undefined;
    });
    useCompose.setState((s) => ({ preparing: Math.max(0, s.preparing - 1), photos: kept ? [...s.photos, kept] : s.photos }));
  }
}
