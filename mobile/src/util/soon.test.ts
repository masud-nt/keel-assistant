import { AppState } from "react-native";
import { soon, steadily } from "./soon";

const listen = AppState.addEventListener as jest.Mock;
const look = (state: "active" | "background") => {
  AppState.currentState = state;
  for (const [, heard] of listen.mock.calls) heard(state);
};
beforeEach(() => {
  jest.useFakeTimers();
  listen.mockClear();
  look("active");
});
afterEach(() => jest.useRealTimers());

it("waits for a pause while the app is in front", () => {
  const work = jest.fn();
  const s = soon(work, 500);
  s.call();
  jest.advanceTimersByTime(400);
  s.call();
  jest.advanceTimersByTime(400);
  expect(work).not.toHaveBeenCalled();
  jest.advanceTimersByTime(100);
  expect(work).toHaveBeenCalledTimes(1);
});
it("doesn't wait where timers stand still", () => {
  const work = jest.fn();
  const s = soon(work, 500);
  s.call();
  look("background");
  expect(work).toHaveBeenCalledTimes(1);
  s.call();
  expect(work).toHaveBeenCalledTimes(2);
  look("active");
  look("background");
  expect(work).toHaveBeenCalledTimes(2);
});
it("does nothing more once stopped", () => {
  const work = jest.fn();
  const s = soon(work, 500);
  s.call();
  s.stop();
  look("background");
  jest.runAllTimers();
  expect(work).not.toHaveBeenCalled();
});

it("steadily runs in between, however often it is called", () => {
  jest.useFakeTimers();
  AppState.currentState = "active";
  const work = jest.fn();
  const s = steadily(work, 1000);
  for (let i = 0; i < 30; i++) {
    s.call();
    jest.advanceTimersByTime(100);
  }
  expect(work.mock.calls.length).toBeGreaterThanOrEqual(2);
  expect(work.mock.calls.length).toBeLessThanOrEqual(3);
  s.stop();
  jest.useRealTimers();
});
