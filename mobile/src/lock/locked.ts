import { createContext } from "react";

/** Whether the app lock covers the pages. A window of its own, like a photo at full size, would lie above the lock, so it has to hide itself. */
export const LockedContext = createContext(false);
