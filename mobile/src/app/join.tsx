import { useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useStore } from "zustand";
import { Failure, InputBox, useSubmit } from "../account/Form";
import { showInvite } from "../account/words";
import { home, session } from "../core/app";
import { hasData } from "../core/files";
import { EDGE, useColors } from "../theme/theme";
import { Button } from "../ui/Button";
import { openConfirm } from "../ui/confirm";
import { Mark } from "../ui/Mark";
import { T } from "../ui/Text";

/** Between having an account and using Keel: an invite code, or a pause the owner has put on it. */
export default function JoinScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const account = useStore(session.store, (s) => s.account);
  const [code, setCode] = useState("");
  const { busy, failure, field, submit } = useSubmit();
  const paused = account?.access === "blocked";
  const signOut = () => {
    // Someone who has been using Keel can have changes here that never reached the server.
    if (!account || !hasData(account.user.id)) return home.leave();
    openConfirm({ title: "Sign out?", text: "Your notes leave this phone. Everything that reached the server stays safe there, but changes made here since this phone was last online are lost.", yes: "Sign out and remove them", danger: true, onYes: home.leave });
  };
  const go = () => void (paused ? submit({}, session.refresh) : submit({ code }, () => session.join(code)));
  return (
    <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" style={{ backgroundColor: c.paper }} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: EDGE, paddingTop: insets.top + 34, paddingBottom: insets.bottom + 20 }}>
      <Mark size={38} />
      <T v="display" style={{ marginTop: 24 }}>
        {paused ? "Your access is paused" : `Hello, ${account?.user.name.split(" ")[0]}`}
      </T>
      <T c="ink2" style={{ marginTop: 8 }}>
        {paused ? "Your notes are safe. Ask whoever invited you to let you back in." : "Keel is in a small test with friends and family, so there's one more step: the code from your invite."}
      </T>
      <View style={{ gap: 18, marginTop: 28 }}>
        {paused ? null : (
          <InputBox
            testID="invite-code"
            label="Invite code"
            {...field("code", code, (typed) => setCode(showInvite(typed)))}
            autoFocus
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="ABCD-EFGH"
            maxLength={14}
            returnKeyType="go"
            onSubmitEditing={go}
            style={{ fontSize: 22, fontWeight: "600", letterSpacing: 2 }}
          />
        )}
        <Failure text={failure} />
        <Button kind="primary" label={paused ? "Check again" : "Start using Keel"} busy={busy} onPress={go} testID="submit" />
      </View>
      <View style={{ flex: 1 }} />
      <T v="small" c="ink3" center style={{ marginTop: 32 }}>
        Signed in as {account?.user.email}
      </T>
      <Button kind="plain" small label="Sign out" onPress={signOut} testID="sign-out" style={{ alignSelf: "center", marginTop: 4 }} />
    </KeyboardAwareScrollView>
  );
}
