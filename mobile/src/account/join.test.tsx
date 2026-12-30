import { fireEvent, render, screen } from "@testing-library/react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createStore } from "zustand/vanilla";
import JoinScreen from "../app/join";
import { SheetHost } from "../ui/overlay";
import type { SessionState } from "./session";

const metrics = { frame: { x: 0, y: 0, width: 400, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const mockLeave = jest.fn();
let mockHere = false;
const mockSession = createStore<SessionState>(() => ({}));
jest.mock("../core/app", () => ({
  home: { leave: () => mockLeave() },
  session: {
    get store() {
      return mockSession;
    },
  },
}));
jest.mock("../core/files", () => ({ hasData: () => mockHere }));

const open = async (access: "none" | "blocked") => {
  mockLeave.mockClear();
  mockSession.setState({ token: "t", account: { user: { id: "u1", name: "Mia Noor", email: "mia@example.com", joined: "2026-12-30T05:00:00.000Z" }, access, password: true, google: false } });
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <GestureHandlerRootView>
        <JoinScreen />
        <SheetHost />
      </GestureHandlerRootView>
    </SafeAreaProvider>,
  );
  await fireEvent.press(screen.getByTestId("sign-out"));
};

it("someone who never got in can simply leave", async () => {
  mockHere = false;
  await open("none");
  expect(mockLeave).toHaveBeenCalled();
});
it("someone who is paused is told first that changes may be lost", async () => {
  mockHere = true;
  await open("blocked");
  expect(mockLeave).not.toHaveBeenCalled();
  expect(screen.getByText(/are lost/)).toBeTruthy();
  await fireEvent.press(screen.getByText("Sign out and remove them"));
  expect(mockLeave).toHaveBeenCalled();
});
