jest.mock("expo-secure-store", () => {
  const mem = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (k: string) => mem.get(k) ?? null),
    setItemAsync: jest.fn(async (k: string, v: string) => void mem.set(k, v)),
    deleteItemAsync: jest.fn(async (k: string) => void mem.delete(k)),
  };
});
import { builtInConfig, loadConfig, saveConfig } from "./store";

const env = { url: "https://built.in/", token: "built-token" };

describe("built-in config", () => {
  it("is used when nothing was saved in Settings", async () => {
    expect(await loadConfig(builtInConfig(env))).toEqual({ baseUrl: "https://built.in", token: "built-token" });
  });

  it("a config saved in Settings overrides it", async () => {
    await saveConfig({ baseUrl: "http://localhost:8787", token: "devtoken" });
    expect(await loadConfig(builtInConfig(env))).toEqual({ baseUrl: "http://localhost:8787", token: "devtoken" });
  });

  it("is ignored when incomplete", () => {
    expect(builtInConfig({ url: "https://built.in", token: "" })).toBeNull();
    expect(builtInConfig({})).toBeNull();
  });
});
