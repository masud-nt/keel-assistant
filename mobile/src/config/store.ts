import * as SecureStore from "expo-secure-store";
import type { ApiConfig } from "../api/client";

const K_URL = "pa.baseUrl";
const K_TOKEN = "pa.token";

export async function loadConfig(): Promise<ApiConfig | null> {
  const [baseUrl, token] = await Promise.all([SecureStore.getItemAsync(K_URL), SecureStore.getItemAsync(K_TOKEN)]);
  return baseUrl && token ? { baseUrl, token } : null;
}

export async function saveConfig(c: ApiConfig): Promise<void> {
  await SecureStore.setItemAsync(K_URL, c.baseUrl.trim().replace(/\/+$/, ""));
  await SecureStore.setItemAsync(K_TOKEN, c.token.trim());
}
