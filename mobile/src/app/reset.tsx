import { useRef, useState } from "react";
import { View } from "react-native";
import { Failure, InputBox, useSubmit } from "../account/Form";
import { accounts } from "../core/app";
import type { InputRef } from "../ui/bits";
import { Button } from "../ui/Button";
import { showToast } from "../ui/overlay";
import { goBack, Page } from "../ui/Page";
import { T } from "../ui/Text";

/** A new password, with a code from whoever runs this Keel. */
export default function ResetScreen() {
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const second = useRef<InputRef>(null);
  const { busy, failure, field, submit } = useSubmit();
  const go = async () => {
    if (!(await submit({ code, password }, () => accounts.resetPassword(code, password)))) return;
    goBack();
    showToast("Password changed. Sign in with the new one.");
  };
  return (
    <Page>
      <T v="display">New password</T>
      <T c="ink2" style={{ marginTop: 8 }}>
        Ask whoever invited you for a reset code. They can make one in their Keel, under People. It works once, for a day.
      </T>
      <View style={{ gap: 18, marginTop: 28 }}>
        <InputBox testID="reset-code" label="Reset code" {...field("code", code, setCode)} autoFocus autoCapitalize="characters" autoComplete="off" maxLength={20} returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => second.current?.focus()} />
        <InputBox ref={second} testID="new-password" label="New password" secret {...field("password", password, setPassword)} autoComplete="new-password" placeholder="At least 8 characters" maxLength={128} returnKeyType="go" onSubmitEditing={() => void go()} />
        <Failure text={failure} />
        <Button kind="primary" label="Change password" busy={busy} onPress={() => void go()} testID="submit" />
      </View>
    </Page>
  );
}
