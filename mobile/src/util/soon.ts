import { AppState } from "react-native";

export type Soon = { call(): void; stop(): void };

/**
 * Runs something a moment after the last call. Android stops an app's timers once it is out of sight, so there it runs at
 * once, and what is still waiting runs on the way out.
 */
export function soon(work: () => void, ms: number): Soon {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    clearTimeout(timer);
    timer = undefined;
    work();
  };
  const listening = AppState.addEventListener("change", (state) => {
    if (state !== "active" && timer) run();
  });
  return {
    call() {
      clearTimeout(timer);
      if (AppState.currentState === "active") timer = setTimeout(run, ms);
      else run();
    },
    stop() {
      clearTimeout(timer);
      timer = undefined;
      listening.remove();
    },
  };
}
