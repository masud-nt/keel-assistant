import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";
import { router, Stack, type Href } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useStore } from "zustand";
import { stageOf } from "../account/session";
import { home, session } from "../core/app";
import { CoreProvider } from "../core/context";
import { LockGate } from "../lock/LockGate";
import { whenTapped } from "../notify/expo";
import { useColors } from "../theme/theme";
import { ToolLab } from "../tool/ToolView";
import { SheetHost, ToastHost } from "../ui/overlay";

void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ duration: 180, fade: true });

export const unstable_settings = { anchor: "(tabs)" };

export default function RootLayout() {
  const c = useColors();
  const stage = useStore(session.store, stageOf);
  const owner = useStore(session.store, (s) => s.account?.access === "owner");
  const core = useStore(home.store, (s) => s.core);
  const door = ({ in: "/", join: "/join", welcome: "/welcome" } as const)[stage];
  // Pages of someone who has just left still need their things for the moment it takes to remove them.
  const [last, setLast] = useState(core);
  if (core && core !== last) setLast(core);
  useEffect(() => {
    SplashScreen.hide();
    return whenTapped((path) => router.push(path as Href));
  }, []);
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(c.paper);
  }, [c.paper]);
  return (
    <GestureHandlerRootView style={[StyleSheet.absoluteFill, { backgroundColor: c.paper }]}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <CoreProvider core={core ?? last}>
            <StatusBar style="auto" />
            <LockGate data={core?.data}>
              <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.paper }, animation: "slide_from_right", animationDuration: 240 }}>
                <Stack.Protected guard={stage === "in"} redirectTo={door}>
                  <Stack.Screen name="(tabs)" options={{ animation: "fade" }} />
                  <Stack.Screen name="assistant" options={{ animation: "slide_from_bottom" }} />
                  <Stack.Screen name="item/[id]" />
                  <Stack.Screen name="project/[id]" />
                  <Stack.Screen name="focus/[id]" />
                  <Stack.Screen name="review" />
                  <Stack.Screen name="insights" />
                  <Stack.Screen name="settings" />
                  <Stack.Screen name="account" />
                  <Stack.Screen name="knows" />
                  <Stack.Protected guard={owner}>
                    <Stack.Screen name="people" />
                  </Stack.Protected>
                </Stack.Protected>
                <Stack.Protected guard={stage === "join"} redirectTo={door}>
                  <Stack.Screen name="join" options={{ animation: "fade" }} />
                </Stack.Protected>
                <Stack.Protected guard={stage === "welcome"} redirectTo={door}>
                  <Stack.Screen name="welcome" options={{ animation: "fade" }} />
                  <Stack.Screen name="sign-in" />
                  <Stack.Screen name="reset" />
                </Stack.Protected>
              </Stack>
              <ToolLab />
              <SheetHost />
              <ToastHost />
            </LockGate>
          </CoreProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
