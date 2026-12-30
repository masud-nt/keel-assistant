import { advance, elapsed, left, pause, resume, start } from "./session";

const T0 = 1_000_000;
const MIN = 60_000;

it("counts time by the clock, so it stays right while the phone sleeps", () => {
  let s = start("a", 25, T0);
  expect([elapsed(s, T0 + 5 * MIN), left(s, T0 + 5 * MIN)]).toEqual([5 * MIN, 20 * MIN]);
  s = pause(s, T0 + 5 * MIN);
  expect(left(s, T0 + 60 * MIN)).toBe(20 * MIN);
  s = resume(s, T0 + 60 * MIN);
  expect(left(s, T0 + 61 * MIN)).toBe(19 * MIN);
  expect(left(s, T0 + 90 * MIN)).toBe(-10 * MIN);
});
it("an open session has no end", () => {
  expect(left(start("a", 0, T0), T0 + 5 * MIN)).toBeUndefined();
});
it("hands over whole minutes once", () => {
  const s = start("a", 25, T0);
  const one = advance(s, T0 + 5.5 * MIN);
  expect(one.minutes).toBe(5);
  const two = advance(one.session, T0 + 6.2 * MIN);
  expect(two.minutes).toBe(1);
  expect(elapsed(two.session, T0 + 6.2 * MIN)).toBe(6.2 * MIN);
});
