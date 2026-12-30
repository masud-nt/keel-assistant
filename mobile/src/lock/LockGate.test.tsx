import { AppState } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { Entry } from "@pa/shared";
import type { Api } from "../api/client";
import { CoreProvider } from "../core/context";
import { createCore } from "../core/core";
import { memoryStorage } from "../data/storage";
import { Photo } from "../ui/Photo";
import { LockGate } from "./LockGate";

let mockProve = async () => ({ success: false });
jest.mock("expo-local-authentication", () => ({ SecurityLevel: { NONE: 0 }, getEnrolledLevelAsync: async () => 3, authenticateAsync: () => mockProve() }));

const metrics = { frame: { x: 0, y: 0, width: 400, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const AT = "2026-12-30T05:00:00.000Z";
const receipt: Entry = { id: "p", kind: "image", title: "Receipt", created_at: AT, updated_at: AT, attrs: { file: { key: "k", mime: "image/jpeg", width: 10, height: 10 } } };
const look = (state: "active" | "background") =>
  act(async () => {
    AppState.currentState = state;
    for (const [, heard] of (AppState.addEventListener as jest.Mock).mock.calls) heard(state);
  });

it("covers a photo that was open full size, and brings it back", async () => {
  const core = createCore({ storage: memoryStorage(), api: () => ({ fileUrl: (k: string) => `https://server/${k}`, authHeaders: {} }) as unknown as Api, newId: () => "n", read: async () => new ArrayBuffer(0) });
  const clock = jest.spyOn(Date, "now");
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <CoreProvider core={core}>
        <LockGate data={core.data}>
          <Photo e={receipt} size={80} />
        </LockGate>
      </CoreProvider>
    </SafeAreaProvider>,
  );
  core.data.setPrefs({ lock: true });
  await fireEvent.press(screen.getByLabelText("Receipt"));
  expect(screen.getByLabelText("Close photo")).toBeTruthy();

  clock.mockReturnValue(1_000_000);
  await look("background");
  clock.mockReturnValue(1_000_000 + 120_000);
  await look("active");
  expect(screen.getByTestId("locked")).toBeTruthy();
  expect(screen.queryByLabelText("Close photo", { includeHiddenElements: true })).toBeNull();

  mockProve = async () => ({ success: true });
  await fireEvent.press(screen.getByTestId("unlock"));
  expect(screen.queryByTestId("locked")).toBeNull();
  expect(screen.getByLabelText("Close photo")).toBeTruthy();
});
