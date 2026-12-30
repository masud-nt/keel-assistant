import { finishGoogle } from "../account/browser";

/** Decides which page an address from outside the app opens. */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  const host = /^\w+:\/\/([\w-]+)/.exec(path)?.[1];
  // The browser coming back from Google. While the app was open the sign-in page is waiting for it already.
  if (host === "signed-in") {
    if (initial) void finishGoogle(path);
    return initial ? "/" : null;
  }
  // Something shared from another app. The time makes a second one count while the page is still open.
  if (host === "expo-sharing") return `/assistant?shared=${Date.now()}`;
  return path;
}
