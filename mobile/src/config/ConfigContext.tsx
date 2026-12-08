import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createApi, type Api, type ApiConfig } from "../api/client";
import { loadConfig, saveConfig } from "./store";

type Ctx = { config: ApiConfig | null; api: Api | null; ready: boolean; save(c: ApiConfig): Promise<void> };
const ConfigCtx = createContext<Ctx>({ config: null, api: null, ready: false, save: async () => {} });

export function ConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<ApiConfig | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    loadConfig().then((c) => {
      setConfig(c);
      setReady(true);
    });
  }, []);
  const save = useCallback(async (c: ApiConfig) => {
    await saveConfig(c);
    setConfig(await loadConfig());
  }, []);
  const api = useMemo(() => (config ? createApi(config) : null), [config]);
  return <ConfigCtx.Provider value={{ config, api, ready, save }}>{children}</ConfigCtx.Provider>;
}

export const useConfig = () => useContext(ConfigCtx);
