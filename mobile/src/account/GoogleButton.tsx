import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { accounts } from "../core/app";
import { useColors } from "../theme/theme";
import { Button } from "../ui/Button";
import { GoogleLogo } from "../ui/Mark";
import { T } from "../ui/Text";
import { signInWithGoogle } from "./browser";
import { Failure } from "./Form";
import { explain } from "./words";

const offers = createStore(() => ({ google: false }));
let asked = false;
/** Whether the server can sign people in through Google. It can once the keys have been added there. */
export function useGoogle(): boolean {
  useEffect(() => {
    if (asked) return;
    asked = true;
    accounts.offers().then(
      (o) => offers.setState({ google: !!o.google }),
      () => (asked = false),
    );
  }, []);
  return useStore(offers, (s) => s.google);
}

/** The other way in. Shows nothing while the server doesn't offer it. */
export function GoogleButton() {
  const c = useColors();
  const offered = useGoogle();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  if (!offered) return null;
  const go = async () => {
    setBusy(true);
    setFailure(undefined);
    await signInWithGoogle().catch((e: unknown) => setFailure(explain(e).text));
    setBusy(false);
  };
  const line = { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: c.line };
  return (
    <View style={{ gap: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={line} />
        <T v="small" c="ink3">
          or
        </T>
        <View style={line} />
      </View>
      <Button label="Continue with Google" front={<GoogleLogo />} busy={busy} onPress={() => void go()} testID="google" />
      <Failure text={failure} />
    </View>
  );
}
