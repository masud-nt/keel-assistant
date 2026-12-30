import { moveStep, stepsOf, withStep, withoutStep, withText, withToggled } from "./steps";

const e = (steps: unknown) => ({ id: "a", kind: "task", title: "a", created_at: "", updated_at: "", attrs: { steps } });

it("reads steps, and ignores anything that isn't one", () => {
  expect(stepsOf(e([{ t: "One" }, { t: "Two", done: true }, "junk", { done: true }, null]))).toEqual([{ t: "One" }, { t: "Two", done: true }]);
  expect(stepsOf(e(undefined))).toEqual([]);
  expect(stepsOf(e("x"))).toEqual([]);
});
it("changes a list without touching the old one", () => {
  const a = [{ t: "One" }, { t: "Two" }];
  expect(withStep(a, " Three ")).toEqual([{ t: "One" }, { t: "Two" }, { t: "Three" }]);
  expect(withStep(a, "  ")).toBe(a);
  expect(withToggled(a, 1)).toEqual([{ t: "One" }, { t: "Two", done: true }]);
  expect(withToggled(withToggled(a, 1), 1)).toEqual(a);
  expect(withText(a, 0, "Uno")).toEqual([{ t: "Uno" }, { t: "Two" }]);
  expect(withText(a, 0, " ")).toEqual([{ t: "Two" }]);
  expect(withoutStep(a, 0)).toEqual([{ t: "Two" }]);
  expect(moveStep(a, 1, 0)).toEqual([{ t: "Two" }, { t: "One" }]);
  expect(a).toEqual([{ t: "One" }, { t: "Two" }]);
});
