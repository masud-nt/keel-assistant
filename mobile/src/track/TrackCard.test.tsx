import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { Action } from "@pa/shared";
import type { Api } from "../api/client";
import { CoreProvider, setNow, useData } from "../core/context";
import { createCore } from "../core/core";
import { memoryStorage } from "../data/storage";
import { OwnFields } from "../item/OwnFields";
import { SheetHost } from "../ui/overlay";
import { TrackCard } from "./TrackCard";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

const AT = Date.parse("2026-12-30T05:00:00.000Z");
let now = AT;
async function open(action: Action) {
  now = AT;
  jest.useFakeTimers({ now });
  setNow(new Date(now));
  let n = 0;
  const storage = memoryStorage();
  storage.write({ settings: { tz: "Asia/Dhaka" } });
  const core = createCore({ storage, api: () => ({ sync: () => Promise.reject(new Error("offline")) }) as unknown as Api, newId: () => `n${++n}`, read: async () => new ArrayBuffer(0), now: () => new Date(now) });
  core.edits.act([action]);
  const id = [...core.data.get().entries.values()].find((e) => e.kind !== "type")!.id;
  const Page = () => {
    const e = useData((s) => s.entries.get(id))!;
    return <>{e.kind === "person" ? <OwnFields e={e} /> : <TrackCard e={e} />}</>;
  };
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 400, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <GestureHandlerRootView>
        <CoreProvider core={core}>
          <Page />
          <SheetHost />
        </CoreProvider>
      </GestureHandlerRootView>
    </SafeAreaProvider>,
  );
  const later = (ms: number) =>
    act(async () => {
      now += ms;
      jest.advanceTimersByTime(ms > 5000 ? 1000 : ms);
      setNow(new Date(now));
    });
  return { core, get: () => core.data.get().entries.get(id)!, later };
}
afterEach(() => jest.useRealTimers());

it("a timer counts down, pauses, and says when it is over", async () => {
  const t = await open({ do: "add", kind: "timer", title: "Eggs", timer: "6 minutes" });
  expect(screen.getByText("6:00")).toBeTruthy();
  await t.later(60_000);
  expect(screen.getByText("5:00")).toBeTruthy();
  await fireEvent.press(screen.getByTestId("timer-pause"));
  await t.later(60_000);
  expect(screen.getByText("5:00")).toBeTruthy();
  await fireEvent.press(screen.getByTestId("timer-pause"));
  await t.later(301_000);
  expect(screen.getByText("Time's up")).toBeTruthy();
  await fireEvent.press(screen.getByTestId("timer-stop"));
  expect(t.get().status).toBe("done");
});
it("a counter starts again and keeps the best", async () => {
  const t = await open({ do: "add", kind: "habit", title: "No coffee", counter: "3 days ago" });
  expect(screen.getByText("3 days")).toBeTruthy();
  await fireEvent.press(screen.getByTestId("counter-slip"));
  expect(screen.getByText("0 h")).toBeTruthy();
  expect(screen.getByText("Best: 3 days")).toBeTruthy();
  expect(t.get().attrs!.counter).toMatchObject({ best: 3 });
});
it("a daily check goes from open to done to skipped", async () => {
  const t = await open({ do: "add", kind: "medicine", title: "Napa", check: ["breakfast 9:00", "dinner"] });
  await fireEvent.press(screen.getByTestId("slot-1"));
  expect(t.get().attrs!.check).toMatchObject({ marks: { "2026-12-30": [null, 1] } });
  await fireEvent.press(screen.getByTestId("slot-1"));
  expect(screen.getByText("Skipped")).toBeTruthy();
});
it("a log adds up what is typed", async () => {
  await open({ do: "add", kind: "expense", title: "Lunch", log: "taka", value: 120 });
  await fireEvent.changeText(screen.getByTestId("log-value"), "80");
  await fireEvent.press(screen.getByTestId("log-add"));
  expect(screen.getByText("200")).toBeTruthy();
});
it("a goal counts up and down", async () => {
  await open({ do: "add", kind: "habit", title: "Water", goal: "8 glasses a day" });
  await fireEvent.press(screen.getByTestId("progress-more"));
  await fireEvent.press(screen.getByTestId("progress-more"));
  await fireEvent.press(screen.getByTestId("progress-less"));
  expect(screen.getByText("of 8 glasses today")).toBeTruthy();
  expect(screen.getByText("1")).toBeTruthy();
});
it("own facts can be changed, emptied and added", async () => {
  const t = await open({ do: "add", kind: "person", title: "Karim", fields: { phone: "01711 000000" } });
  await fireEvent(screen.getByTestId("field-f_phone"), "focus", {});
  await fireEvent.changeText(screen.getByTestId("field-f_phone"), "01811 000000");
  await fireEvent(screen.getByTestId("field-f_phone"), "blur", {});
  expect(t.get().attrs!.f_phone).toBe("01811 000000");
  expect(screen.getByLabelText("Call 01811 000000")).toBeTruthy();
  await fireEvent.press(screen.getByTestId("add-field"));
  await fireEvent.changeText(screen.getByTestId("field-name"), "Birthday");
  await fireEvent.changeText(screen.getByTestId("field-value"), "4 March");
  await fireEvent.press(screen.getByTestId("field-add"));
  expect(t.get().attrs!.f_birthday).toBe("4 March");
});
