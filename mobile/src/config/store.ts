import * as SecureStore from "expo-secure-store";
import type { ApiConfig } from "../api/client";

const K_URL = "pa.baseUrl";
const K_TOKEN = "pa.token";

const clean = (c: ApiConfig): ApiConfig => ({ baseUrl: c.baseUrl.trim().replace(/\/+$/, ""), token: c.token.trim() });

/**
 * Server URL + token baked in at build time from mobile/.env.local (written by `npm run env`, never committed).
 * Personal-use convenience until real sign-in exists. Expo only inlines EXPO_PUBLIC_* when read literally.
 */
export function builtInConfig(
  env: { url?: string; token?: string } = { url: process.env.EXPO_PUBLIC_API_URL, token: process.env.EXPO_PUBLIC_API_TOKEN },
): ApiConfig | null {
  const baseUrl = env.url ?? "";
  const token = env.token ?? "";
  return baseUrl.trim() && token.trim() ? clean({ baseUrl, token }) : null;
}

/** A config saved in Settings wins; otherwise the built-in one. */
export async function loadConfig(builtIn: ApiConfig | null = builtInConfig()): Promise<ApiConfig | null> {
  const [baseUrl, token] = await Promise.all([SecureStore.getItemAsync(K_URL), SecureStore.getItemAsync(K_TOKEN)]);
  return baseUrl && token ? { baseUrl, token } : builtIn;
}

export async function saveConfig(c: ApiConfig): Promise<void> {
  const v = clean(c);
  await SecureStore.setItemAsync(K_URL, v.baseUrl);
  await SecureStore.setItemAsync(K_TOKEN, v.token);
}
