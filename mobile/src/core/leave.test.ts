import { setFocus, setText, useCompose } from "../assistant/compose";
import { catchUp, useCatchup } from "../project/catchup";
import { runLeave } from "./leave";
import type { Assistant } from "../assistant/assistant";
import { renderHook } from "@testing-library/react-native";

jest.mock("../media/photos", () => ({}));

it("nothing one person was writing or reading is there for the next", async () => {
  setText("private thought");
  setFocus("project1");
  await catchUp({ ask: async () => ({ text: "Where it stands", actions: [] }) } as unknown as Assistant, "project1");
  runLeave();
  expect(useCompose.getState()).toEqual({ text: "", photos: [], preparing: 0, focusId: undefined });
  const { result } = await renderHook(() => useCatchup("project1"));
  expect(result.current).toBeUndefined();
});
