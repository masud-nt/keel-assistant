import type { Action } from "./actions";
import type { AssistantContext, Mode } from "./context";

/** A photo already uploaded to storage. */
export type PhotoRef = { key: string; mime: string };

export type ChatRequest = { mode: Mode; text: string; context: AssistantContext; photos?: PhotoRef[] };

export type StreamEvent =
  /** One thing the assistant wants to do. */
  | { e: "action"; action: Action }
  /** The next piece of the reply. */
  | { e: "text"; d: string }
  | { e: "done"; model: string; ms?: number; tokens?: { in: number; out: number } }
  /** "quota": the free daily allowance is used up. "unavailable": worth trying again later. */
  | { e: "error"; code: "quota" | "unavailable" | "internal" };

export const encodeEvent = (event: StreamEvent): string => `data: ${JSON.stringify(event)}\n\n`;

/** Reads events from text that arrives in arbitrary pieces. */
export function createEventReader(onEvent: (event: StreamEvent) => void): { push(chunk: string): void; end(): void } {
  let buffer = "";
  const line = (text: string) => {
    if (!text.startsWith("data:")) return;
    let event: StreamEvent;
    try {
      event = JSON.parse(text.slice(5)) as StreamEvent;
    } catch {
      return;
    }
    onEvent(event);
  };
  return {
    push(chunk) {
      buffer += chunk;
      let cut: number;
      while ((cut = buffer.indexOf("\n")) >= 0) {
        line(buffer.slice(0, cut).trimEnd());
        buffer = buffer.slice(cut + 1);
      }
    },
    end() {
      line(buffer.trim());
      buffer = "";
    },
  };
}
