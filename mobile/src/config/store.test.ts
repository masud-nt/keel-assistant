jest.mock("expo-secure-store", () => {
  const mem = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (k: string) => mem.get(k) ?? null),
    setItemAsync: jest.fn(async (k: string, v: string) => void mem.set(k, v)),
    deleteItemAsync: jest.fn(async (k: string) => void mem.delete(k)),
  };
});
import { loadConfig, saveConfig } from "./store";

describe("config store", () => {
  it("loadConfig with nothing saved → null", async () => {
    expect(await loadConfig()).toBeNull();
  });
  it("saveConfig then loadConfig round-trips and trims", async () => {
    await saveConfig({ baseUrl: " http://10.0.2.2:8787/ ", token: " devtoken " });
    expect(await loadConfig()).toEqual({ baseUrl: "http://10.0.2.2:8787", token: "devtoken" });
  });
});
