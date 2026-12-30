import type { Zone } from "@pa/shared";
import { ApiError } from "../api/http";
import { clock } from "../data/format";
import { AssistantError, type Problem } from "./assistant";

/** The free allowance starts again at midnight UTC. */
export const resetsAt = (zone: Zone, now: Date): string => clock(zone.toLocal(`${now.toISOString().slice(0, 10)}T00:00:00Z`).time);

export function problemText(e: unknown, resets = "tomorrow morning"): string {
  const problem: Problem = e instanceof AssistantError ? e.problem : "unavailable";
  if (problem === "offline") return "You're offline. Try again when you're connected.";
  if (problem === "quota") return `Today's free allowance is used up. It starts again at ${resets}.`;
  if (problem === "limit") return `You've reached today's number of messages. You can send more after ${resets}.`;
  return "The assistant didn't answer. Try again in a moment.";
}

export function photoProblem(e: unknown): string {
  if (e instanceof ApiError && e.status === 0) return "You're offline. A photo needs a connection.";
  if (e instanceof ApiError && e.code === "daily_limit") return "That's all the photos for today. You can add more tomorrow.";
  return "The photo couldn't be saved. Try again in a moment.";
}

/** Under a message that is still waiting. */
export function waitingText(problem: Problem | undefined, resets: string): string {
  if (problem === "offline") return "Saved. It's read as soon as Keel is open and online.";
  if (problem === "quota") return `Saved. Today's allowance is used up. It's read when you open Keel after ${resets}.`;
  if (problem === "limit") return `Saved. You've reached today's number of messages. It's read when you open Keel after ${resets}.`;
  if (problem === "unavailable") return "Not answered yet.";
  return "Next in line";
}
