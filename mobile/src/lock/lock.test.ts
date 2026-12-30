import { createLock } from "./lock";

function setup(on = true) {
  let now = 0;
  let wanted = on;
  const lock = createLock({ wanted: () => wanted, now: () => now });
  return { lock, wait: (s: number) => (now += s * 1000), want: (w: boolean) => (wanted = w), locked: () => lock.store.getState().locked };
}

it("is closed when the app starts, and opens once", () => {
  const t = setup();
  expect(t.locked()).toBe(true);
  t.lock.open();
  expect(t.locked()).toBe(false);
});
it("forgives a short look at another app, but not a long one", () => {
  const t = setup();
  t.lock.open();
  t.lock.left();
  t.wait(20);
  t.lock.back();
  expect(t.locked()).toBe(false);
  t.lock.left();
  t.wait(61);
  t.lock.back();
  expect(t.locked()).toBe(true);
});
it("does nothing for someone who hasn't asked for it", () => {
  const t = setup(false);
  expect(t.locked()).toBe(false);
  t.lock.left();
  t.wait(3600);
  t.lock.back();
  expect(t.locked()).toBe(false);
  // Turned on while the app is open: it is theirs already.
  t.want(true);
  t.lock.left();
  t.wait(5);
  t.lock.back();
  expect(t.locked()).toBe(false);
});
