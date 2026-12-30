import { createStore } from "zustand/vanilla";

/** Long enough to copy something from another app. */
const GRACE = 60_000;

/** Decides when the app has to be opened with a fingerprint or the phone's PIN again. */
export function createLock({ wanted, now = Date.now }: { wanted(): boolean; now?(): number }) {
  const store = createStore<{ locked: boolean }>(() => ({ locked: wanted() }));
  let since: number | undefined;
  return {
    store,
    open: () => store.setState({ locked: false }),
    left(): void {
      since ??= now();
    },
    back(): void {
      if (wanted() && since !== undefined && now() - since > GRACE) store.setState({ locked: true });
      since = undefined;
    },
  };
}
export type Lock = ReturnType<typeof createLock>;
