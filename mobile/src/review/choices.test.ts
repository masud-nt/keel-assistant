import { zoneFor, type Action, type Entry } from "@pa/shared";
import { applyText, toActions, withSuggestions, withTheRest, type Choices } from "./choices";

const zone = zoneFor("Asia/Dhaka");
const TODAY = "2026-12-30"; // Wednesday
const FIRST = "2026-12-31";
const make = (id: string, p: Partial<Entry> = {}): Entry => ({ id, kind: "task", title: id, status: "open", scheduled_for: TODAY, created_at: "", updated_at: "", ...p });
const items = [make("a"), make("b"), make("c", { due_at: "2027-01-01T18:00:00+06:00" })];
const suggest = (actions: Array<Partial<Action> & { id: string }>, mine: Choices = {}) => withSuggestions(mine, items, actions.map((a) => ({ do: "suggest", ...a }) as Action), { today: TODAY, first: FIRST, zone });

it("takes the assistant's days, but never yesterday's, and never after a deadline", () => {
  expect(suggest([{ id: "a", day: "friday", why: "Friday is quiet" }, { id: "b", day: "today" }, { id: "c", day: "monday" }])).toEqual({
    a: { do: "day", day: "2027-01-01", why: "Friday is quiet" },
    b: { do: "day", day: FIRST },
    c: { do: "day", day: "2027-01-01" },
  });
  expect(suggest([{ id: "a", drop: true, why: "Old" }, { id: "b", day: "whenever" }, { id: "x", day: "friday" }])).toEqual({ a: { do: "drop", why: "Old" } });
});
it("lets something late wait for the day the assistant found, so not everything lands on tomorrow", () => {
  const late = make("late", { due_at: "2026-12-27T18:00:00+06:00" });
  const actions: Action[] = [{ do: "suggest", id: "late", day: "friday" }];
  expect(withSuggestions({}, [late], actions, { today: TODAY, first: FIRST, zone })).toEqual({ late: { do: "day", day: "2027-01-01" } });
});
it("never changes what the user has already chosen", () => {
  const mine: Choices = { a: { do: "done", mine: true } };
  expect(suggest([{ id: "a", day: "friday" }], mine)).toEqual(mine);
});
it("fills the gaps with the emptiest days", () => {
  const days = withTheRest({ a: { do: "drop" } }, items, new Map([["a", FIRST], ["b", "2027-01-02"], ["c", FIRST]]));
  expect(days).toEqual({ a: { do: "drop" }, b: { do: "day", day: "2027-01-02" }, c: { do: "day", day: FIRST } });
});
it("turns choices into changes, and says what the button will do", () => {
  const choices: Choices = { a: { do: "day", day: FIRST }, b: { do: "drop" }, c: { do: "done", mine: true } };
  expect(toActions(items, choices)).toEqual([{ do: "edit", id: "a", day: FIRST }, { do: "drop", id: "b" }, { do: "done", id: "c" }]);
  expect(applyText(items, choices)).toBe("Finish 1, move 1, drop 1");
  expect(applyText(items, choices, "done")).toBe("Finished 1, moved 1, dropped 1");
  expect(applyText(items, { a: { do: "day", day: FIRST } })).toBe("Move 1");
  expect(applyText(items, {})).toBe("Nothing to change");
});
