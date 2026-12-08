import { render, screen, fireEvent } from "@testing-library/react-native";
import { ReceiptCard } from "../ReceiptCard";

describe("ReceiptCard", () => {
  it("shows summary and Undo; pressing calls onUndo", async () => {
    const onUndo = jest.fn();
    await render(<ReceiptCard summary="Saved: 1 task" state="idle" onUndo={onUndo} />);
    expect(screen.getByText("Saved: 1 task")).toBeTruthy();
    await fireEvent.press(screen.getByText("Undo"));
    expect(onUndo).toHaveBeenCalled();
  });
  it("hides Undo when summary is empty", async () => {
    await render(<ReceiptCard summary="" state="idle" onUndo={jest.fn()} />);
    expect(screen.queryByText("Undo")).toBeNull();
  });
  it("shows Undone state and the error text", async () => {
    await render(<ReceiptCard summary="Saved: 1 task" state="undone" onUndo={jest.fn()} />);
    expect(screen.getByText("Undone")).toBeTruthy();
    await render(<ReceiptCard summary="Saved: 1 task" state="error" error="Can't undo — changed since" onUndo={jest.fn()} />);
    expect(screen.getByText("Can't undo — changed since")).toBeTruthy();
  });
});
