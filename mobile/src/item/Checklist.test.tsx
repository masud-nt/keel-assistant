import { fireEvent, render, screen } from "@testing-library/react-native";
import type { Api } from "../api/client";
import { CoreProvider, useData } from "../core/context";
import { createCore } from "../core/core";
import { memoryStorage } from "../data/storage";
import { Checklist } from "./Checklist";
import { stepsOf } from "./steps";

jest.mock("react-native-gesture-handler/ReanimatedSwipeable", () => ({ __esModule: true, default: ({ children }: { children: unknown }) => children }));

const AT = "2026-12-30T05:00:00.000Z";
async function open(steps: string[]) {
  let n = 0;
  const core = createCore({ storage: memoryStorage(), api: () => ({ sync: () => Promise.reject(new Error("offline")) }) as unknown as Api, newId: () => `n${++n}`, read: async () => new ArrayBuffer(0), now: () => new Date(AT) });
  const id = core.edits.add({ kind: "task", title: "Launch" })!;
  core.edits.set(id, { attrs: { steps: steps.map((t) => ({ t })) } });
  const Page = () => <Checklist e={useData((s) => s.entries.get(id))!} />;
  const page = await render(
    <CoreProvider core={core}>
      <Page />
    </CoreProvider>,
  );
  return { ...page, titles: () => stepsOf(core.data.get().entries.get(id)!).map((s) => s.t) };
}

it("a step that was typed is there, also when the page is closed right away", async () => {
  const { unmount, titles } = await open(["Write the outline"]);
  await fireEvent.changeText(screen.getByTestId("add-step"), "Ask Tania");
  await unmount();
  expect(titles()).toEqual(["Write the outline", "Ask Tania"]);
});
it("so is a change to a step", async () => {
  const { unmount, titles } = await open(["Write the outline", "Ask Tania"]);
  await fireEvent(screen.getByDisplayValue("Ask Tania"), "focus", {});
  await fireEvent.changeText(screen.getByDisplayValue("Ask Tania"), "Ask Tania and Rafi");
  await unmount();
  expect(titles()).toEqual(["Write the outline", "Ask Tania and Rafi"]);
});
it("a step taken off the list doesn't come back with what was typed in it", async () => {
  const { titles } = await open(["Write the outline", "Ask Tania"]);
  await fireEvent(screen.getByDisplayValue("Ask Tania"), "focus", {});
  await fireEvent.changeText(screen.getByDisplayValue("Ask Tania"), "Ask Tania and Rafi");
  await fireEvent.press(screen.getByLabelText("Remove step Ask Tania"));
  expect(titles()).toEqual(["Write the outline"]);
});
