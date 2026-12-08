import { render, screen, fireEvent, waitFor } from "@testing-library/react-native";
import { useState } from "react";
import { ChatView } from "../ChatView";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

function Harness({ result }: { result: "ok" | "failed" }) {
  const [text, setText] = useState("keep me");
  return <ChatView items={[]} sending={false} error={null} onSend={async () => result} onUndo={() => {}} text={text} setText={setText} />;
}

describe("ChatView composer", () => {
  it("keeps the text when sending fails", async () => {
    await render(<Harness result="failed" />);
    await fireEvent.press(screen.getByLabelText("Send"));
    await waitFor(() => expect(screen.getByDisplayValue("keep me")).toBeTruthy());
  });
  it("clears the text when sending succeeds", async () => {
    await render(<Harness result="ok" />);
    await fireEvent.press(screen.getByLabelText("Send"));
    await waitFor(() => expect(screen.queryByDisplayValue("keep me")).toBeNull());
  });
});
