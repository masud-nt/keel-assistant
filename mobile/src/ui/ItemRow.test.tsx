import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { zoneFor, type Entry } from "@pa/shared";
import { ItemRow } from "./ItemRow";

// Swiping is native; only the row inside matters here.
jest.mock("react-native-gesture-handler/ReanimatedSwipeable", () => ({ __esModule: true, default: ({ children }: { children: unknown }) => children }));

const task = (p: Partial<Entry> = {}): Entry => ({ id: "a", kind: "task", title: "Pay rent", status: "open", created_at: "1", updated_at: "1", ...p });
const row = (e: Entry, toggle: () => void) => <ItemRow e={e} day="2026-12-30" zone={zoneFor("Asia/Dhaka")} actions={{ toggle } as never} />;
const ticked = () => screen.getByTestId("check-a").props.accessibilityState?.checked;

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it("shows the tick first, then finishes the item", async () => {
  const toggle = jest.fn();
  await render(row(task(), toggle));
  await fireEvent.press(screen.getByTestId("check-a"));
  expect([ticked(), toggle.mock.calls.length]).toEqual([true, 0]);
  await act(async () => void jest.advanceTimersByTime(1000));
  expect(toggle).toHaveBeenCalledTimes(1);
});
it("still finishes the item when someone leaves the page right after ticking it", async () => {
  const toggle = jest.fn();
  const { unmount } = await render(row(task(), toggle));
  await fireEvent.press(screen.getByTestId("check-a"));
  await unmount();
  expect(toggle).toHaveBeenCalledTimes(1);
  await act(async () => void jest.advanceTimersByTime(1000));
  expect(toggle).toHaveBeenCalledTimes(1);
});
it("is open again when a repeating item comes back", async () => {
  const { rerender } = await render(row(task(), jest.fn()));
  await fireEvent.press(screen.getByTestId("check-a"));
  await rerender(row(task({ updated_at: "2", scheduled_for: "2026-12-31" }), jest.fn()));
  expect(ticked()).toBe(false);
});
