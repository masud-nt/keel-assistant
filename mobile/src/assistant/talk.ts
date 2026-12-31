import { isClosed } from "@pa/shared";
import type { Data } from "../data/data";
import type { Assistant } from "./assistant";
import { openThread } from "./compose";

const MAX_HINTS = 60;
/** Names worth listening for. */
export const hintsFrom = (data: Data): string[] => [...data.get().entries.values()].filter((e) => !e.deleted_at && (e.kind === "person" || e.kind === "project") && !isClosed(e)).map((e) => e.title).slice(0, MAX_HINTS);

/** Stands for a conversation that starts with the next message. */
export const NEW_THREAD = "new";
/** The conversation a message goes to. A new one gets its name from it. */
export function threadFor(assistant: Assistant, threadId: string | undefined, text: string): string | undefined {
  if (threadId !== NEW_THREAD) return threadId;
  const id = assistant.begin(text);
  openThread(id);
  return id;
}
