import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { zoneFor, type Zone } from "@pa/shared";
import type { Draft } from "../assistant/assistant";
import type { State } from "../data/data";
import { indexOf, todayOf, type Index, type Today } from "../data/derive";
import type { Core } from "./core";

const CoreContext = createContext<Core | null>(null);
export const CoreProvider = ({ core, children }: { core: Core | undefined; children: ReactNode }) => <CoreContext.Provider value={core ?? null}>{children}</CoreContext.Provider>;

export function useCore(): Core {
  const core = useContext(CoreContext);
  if (!core) throw new Error("CoreProvider is missing");
  return core;
}

/** Part of the user's data. Re-renders only when that part changes. */
export const useData = <T,>(pick: (s: State) => T): T => useStore(useCore().data.store, pick);
export const useDraft = (): Draft | undefined => useStore(useCore().assistant.store, (s) => s.draft);

export const useZone = (): Zone => zoneFor(useData((s) => s.settings.tz));

/** One clock for the whole app. It moves once a minute, and when the app comes back to the front. */
const clock = createStore<{ now: Date }>(() => ({ now: new Date() }));
export const setNow = (now: Date) => clock.setState({ now });
export const useNow = (): Date => useStore(clock, (s) => s.now);

/** The current local day, "2026-12-30". Changes at midnight. */
export function useDay(): string {
  const zone = useZone();
  return useStore(clock, (s) => zone.toLocal(s.now).date);
}

export function useIndex(): Index {
  const entries = useData((s) => s.entries);
  const links = useData((s) => s.links);
  return useMemo(() => indexOf(entries, links), [entries, links]);
}

export function useToday(): Today {
  const entries = useData((s) => s.entries);
  const zone = useZone();
  const day = useDay();
  return useMemo(() => todayOf(entries, day, zone), [entries, day, zone]);
}
