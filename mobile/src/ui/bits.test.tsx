import { AppState, StyleSheet } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { EditText, ToggleRow } from "./bits";

it("the whole row of a setting switches it, not only the little knob", async () => {
  const set = jest.fn();
  await render(<ToggleRow icon="lock" label="App lock" sub="Open Keel with your fingerprint" value={false} onChange={set} testID="toggle-lock" />);
  await fireEvent.press(screen.getByText("App lock"));
  expect(set).toHaveBeenCalledWith(true);
  expect(screen.getByRole("switch", { name: "App lock", checked: false })).toBeTruthy();
});

it("a one-line field keeps the height of its line, whatever is typed in it", async () => {
  await render(<EditText v="title" value="Ann" onSave={() => {}} testID="name" />);
  const height = () => StyleSheet.flatten(screen.getByTestId("name").props.style).minHeight;
  expect(height()).toBeGreaterThanOrEqual(29);
  await fireEvent.changeText(screen.getByTestId("name"), "Anna");
  expect(height()).toBeGreaterThanOrEqual(29);
});

it("saves what is being typed when someone leaves Keel in the middle of it", async () => {
  const save = jest.fn();
  await render(<EditText value="Ann" onSave={save} testID="name" />);
  const leave = async () => {
    AppState.currentState = "background";
    await act(async () => {
      for (const [, heard] of (AppState.addEventListener as jest.Mock).mock.calls) heard("background");
    });
  };
  await leave();
  expect(save).not.toHaveBeenCalled();
  await fireEvent(screen.getByTestId("name"), "focus", {});
  await fireEvent.changeText(screen.getByTestId("name"), "Anna");
  await leave();
  expect(save.mock.calls).toEqual([["Anna"]]);
});
