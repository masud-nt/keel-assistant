import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AppState, BackHandler, Keyboard, StyleSheet, View } from "react-native";
import * as LocalAuthentication from "expo-local-authentication";
import { useStore } from "zustand";
import { useColors } from "../theme/theme";
import { Button } from "../ui/Button";
import { Mark } from "../ui/Mark";
import { T } from "../ui/Text";
import type { Data } from "../data/data";
import { createLock } from "./lock";
import { LockedContext } from "./locked";

/** Asks for a fingerprint, a face or the phone's PIN. */
export async function prove(why: string): Promise<boolean> {
  const { success } = await LocalAuthentication.authenticateAsync({ promptMessage: why, cancelLabel: "Cancel" });
  return success;
}
/** Whether this phone has anything to ask for. */
export const canProve = async (): Promise<boolean> => (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE;

/** Covers everything until the phone's owner has shown who they are. The pages stay where they were underneath. Without `data` nobody is signed in. */
export function LockGate({ data, children }: { data?: Data; children: ReactNode }) {
  const c = useColors();
  const lock = useMemo(() => createLock({ wanted: () => !!data?.get().prefs.lock }), [data]);
  const locked = useStore(lock.store, (s) => s.locked);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => (state === "background" ? lock.left() : state === "active" ? lock.back() : undefined));
    return () => sub.remove();
  }, [lock]);

  const ask = useCallback(async () => {
    setAsking(true);
    // Someone who has taken the lock off their phone since can't be asked for it.
    if (!(await canProve().catch(() => true)) || (await prove("Unlock Keel").catch(() => false))) lock.open();
    setAsking(false);
  }, [lock]);

  useEffect(() => {
    if (!locked) return;
    Keyboard.dismiss();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the phone's dialog opens at once, and the button rests while it is open
    void ask();
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      BackHandler.exitApp();
      return true;
    });
    return () => sub.remove();
  }, [locked, ask]);

  return (
    <>
      <View style={StyleSheet.absoluteFill} importantForAccessibility={locked ? "no-hide-descendants" : "auto"}>
        <LockedContext.Provider value={locked}>{children}</LockedContext.Provider>
      </View>
      {locked ? (
        <View testID="locked" style={[StyleSheet.absoluteFill, { backgroundColor: c.paper, alignItems: "center", justifyContent: "center", gap: 20 }]}>
          <Mark size={56} />
          <T v="heading">Keel is locked</T>
          <Button kind="primary" label="Unlock" disabled={asking} onPress={() => void ask()} testID="unlock" style={{ minWidth: 150, marginTop: 6 }} />
        </View>
      ) : null}
    </>
  );
}
