import { AccessibilityInfo } from "react-native";
import { act, render, screen } from "@testing-library/react-native";
import { initialWindowMetrics, SafeAreaProvider } from "react-native-safe-area-context";
import { showToast, ToastHost } from "./overlay";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
const metrics = initialWindowMetrics ?? { frame: { x: 0, y: 0, width: 400, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const host = () => render(<SafeAreaProvider initialMetrics={metrics}><ToastHost /></SafeAreaProvider>);
const after = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

it("leaves enough time to take something back", async () => {
  await host();
  await act(async () => showToast("Forgotten", { label: "Undo", run: () => {} }));
  await after(6500);
  expect(screen.getByText("Undo")).toBeTruthy();
  await after(1000);
  expect(screen.queryByText("Undo")).toBeNull();
});
it("leaves more time when someone asked Android for it", async () => {
  jest.spyOn(AccessibilityInfo, "getRecommendedTimeoutMillis").mockResolvedValue(30_000);
  await host();
  await act(async () => showToast("Saved"));
  await after(29_000);
  expect(screen.getByText("Saved")).toBeTruthy();
  await after(1500);
  expect(screen.queryByText("Saved")).toBeNull();
});
