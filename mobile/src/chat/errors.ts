import { ApiError } from "../api/client";

export function friendlyError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 401) return "Check your token in Settings";
    if (e.status === 0) return "Can't reach server — check your connection";
    if (e.status === 409) return "Can't undo — changed since";
    return `Something went wrong (${e.status})`;
  }
  return "Something went wrong";
}
