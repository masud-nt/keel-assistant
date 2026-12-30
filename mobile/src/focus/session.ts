/** Time spent on one thing. Everything is worked out from clock times, so nothing is lost while the phone sleeps. */
export type Session = {
  id: string;
  /** How long it should take, in minutes. 0 leaves it open. */
  length: number;
  /** Set while it runs. */
  since?: number;
  /** Milliseconds from before `since`. */
  before: number;
  /** Minutes already written to the item. */
  logged: number;
};

const MIN = 60_000;

export const start = (id: string, length: number, now: number): Session => ({ id, length, since: now, before: 0, logged: 0 });
export const elapsed = (s: Session, now: number): number => s.before + (s.since === undefined ? 0 : now - s.since);
/** What remains, below zero when it is over. Undefined for an open session. */
export const left = (s: Session, now: number): number | undefined => (s.length ? s.length * MIN - elapsed(s, now) : undefined);
export const pause = (s: Session, now: number): Session => ({ ...s, before: elapsed(s, now), since: undefined });
export const resume = (s: Session, now: number): Session => (s.since === undefined ? { ...s, since: now } : s);

/** The full minutes that haven't been written down yet. */
export function advance(s: Session, now: number): { session: Session; minutes: number } {
  const minutes = Math.floor(elapsed(s, now) / MIN) - s.logged;
  return { session: { ...s, logged: s.logged + minutes }, minutes };
}
