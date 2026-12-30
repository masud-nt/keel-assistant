import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { ApiError } from "../api/http";
import { Button } from "../ui/Button";
import { Failure, InputBox, useSubmit } from "./Form";

function SignIn({ work }: { work(): Promise<unknown> }) {
  const [email, setEmail] = useState("");
  const [current, setCurrent] = useState("");
  const { field, failure, submit } = useSubmit();
  return (
    <>
      <InputBox label="Email" testID="email" {...field("email", email, setEmail)} />
      <InputBox label="Password" testID="password" secret {...field("current", current, setCurrent)} />
      <Failure text={failure} />
      <Button label="Sign in" testID="go" onPress={() => void submit({ email, current }, work)} />
    </>
  );
}

it("says what is wrong with a field until it is being corrected, and again if it still is", async () => {
  const work = jest.fn(async () => {});
  await render(<SignIn work={work} />);
  await fireEvent.press(screen.getByTestId("go"));
  expect(screen.getByText(/look like an email/)).toBeTruthy();
  expect(screen.getByText("Enter your password.")).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId("email"), "ann@");
  expect(screen.queryByText(/look like an email/)).toBeNull();
  expect(screen.getByText("Enter your password.")).toBeTruthy();
  await fireEvent.press(screen.getByTestId("go"));
  expect(screen.getByText(/look like an email/)).toBeTruthy();
  expect(work).not.toHaveBeenCalled();
});

it("shows a refusal at the field it is about, and other trouble above the button", async () => {
  const work = jest.fn<Promise<unknown>, []>().mockRejectedValueOnce(new ApiError(401, "INVALID_EMAIL_OR_PASSWORD")).mockRejectedValueOnce(new ApiError(0));
  await render(<SignIn work={work} />);
  await fireEvent.changeText(screen.getByTestId("email"), "ann@example.com");
  await fireEvent.changeText(screen.getByTestId("password"), "nope");
  await fireEvent.press(screen.getByTestId("go"));
  expect(await screen.findByText("Wrong email or password.")).toBeTruthy();
  await fireEvent.press(screen.getByTestId("go"));
  expect(await screen.findByText(/Can't reach Keel/)).toBeTruthy();
  expect(screen.queryByText("Wrong email or password.")).toBeNull();
});
