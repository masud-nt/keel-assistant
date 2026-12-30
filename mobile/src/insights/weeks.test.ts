import { bestWeekday, niceTop, tail, weeksOf } from "./weeks";

const days = (counts: number[]) => counts.map((count, i) => ({ day: `2026-12-${String(i + 3).padStart(2, "0")}`, count, parts: [] })); // from Thursday 3 Dec

it("groups four weeks and finds the strongest weekday", () => {
  const d = days([1, 2, 0, 0, 3, 0, 9, 1, 2, 0, 0, 3, 0, 9, 1, 2, 0, 0, 3, 0, 9, 1, 2, 0, 0, 3, 0, 9]);
  expect(weeksOf(d)).toEqual([
    { from: "2026-12-03", to: "2026-12-09", count: 15 },
    { from: "2026-12-10", to: "2026-12-16", count: 15 },
    { from: "2026-12-17", to: "2026-12-23", count: 15 },
    { from: "2026-12-24", to: "2026-12-30", count: 15 },
  ]);
  expect(bestWeekday(d)).toEqual({ name: "Wednesday", average: 9 });
  expect(bestWeekday(days([0, 0, 0, 0, 0, 0, 0]))).toBeUndefined();
});
it("picks a top for the scale that people can read", () => {
  expect([0, 1, 3, 4, 5, 7, 9, 11, 23].map(niceTop)).toEqual([2, 2, 4, 4, 6, 8, 10, 15, 25]);
});
it("folds what doesn't fit into one last row", () => {
  const rows = [5, 4, 3, 2, 1].map((count, i) => ({ id: `${i}`, count }));
  expect(tail(rows, 5)).toEqual({ shown: rows, rest: 0 });
  expect(tail(rows, 4)).toEqual({ shown: rows.slice(0, 3), rest: 3 });
});
