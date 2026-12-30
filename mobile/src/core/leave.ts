const tasks = new Set<() => void>();

/** For anything kept in memory outside React: how to empty it when someone signs out. */
export const onLeave = (clear: () => void): void => void tasks.add(clear);
/** Runs when an account closes on this phone. */
export const runLeave = (): void => tasks.forEach((clear) => clear());
