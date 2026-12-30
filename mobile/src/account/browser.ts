import * as SecureStore from "expo-secure-store";
import * as WebBrowser from "expo-web-browser";
import { ApiError } from "../api/http";
import { accounts, session } from "../core/app";
import { RETURN } from "./api";
import { readReturn } from "./google";

const STARTED = "keel.google";
const GIVE_UP = 10 * 60_000;

/** Opens Google in the browser. Returns the address it came back with, or nothing when the person closed it. */
async function askGoogle(url: string): Promise<string | undefined> {
  const result = await WebBrowser.openAuthSessionAsync(url, RETURN, { showTitle: false });
  return result.type === "success" ? result.url : undefined;
}
async function enter(url: string): Promise<void> {
  const { token, error } = readReturn(url);
  if (error) throw new ApiError(403, error);
  if (!token) throw new ApiError(-1, "no_token");
  await session.enter(token);
}

/** Returns whether they came back with an answer. */
export async function signInWithGoogle(): Promise<boolean> {
  const page = await accounts.googleSignIn();
  SecureStore.setItem(STARTED, String(Date.now()));
  const url = await askGoogle(page);
  if (!url) return false;
  await enter(url);
  void SecureStore.deleteItemAsync(STARTED);
  return true;
}

/** So Google opens this account next time. */
export async function connectGoogle(): Promise<boolean> {
  const url = await askGoogle(await accounts.googleConnect(session.token() ?? ""));
  if (!url) return false;
  const { error } = readReturn(url);
  if (error) throw new ApiError(403, error);
  await session.refresh();
  return true;
}

/**
 * Android can close the app while the browser is in front, and then starts it again with the answer.
 * Only taken when this phone asked for it: otherwise a link could sign someone into a stranger's account.
 */
export async function finishGoogle(url: string): Promise<void> {
  const started = Number(SecureStore.getItem(STARTED));
  await SecureStore.deleteItemAsync(STARTED);
  if (!started || Date.now() - started > GIVE_UP) return;
  await enter(url).catch((e: unknown) => console.warn("Google sign-in not finished", e instanceof Error ? e.message : e));
}
