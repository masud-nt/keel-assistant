import { useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, BackHandler, Keyboard, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector, ScrollView } from "react-native-gesture-handler";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { Easing, FadeIn, FadeOut, interpolate, SlideInDown, SlideOutDown, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { create } from "zustand";
import { EDGE, radius, useColors } from "../theme/theme";
import { onLeave } from "../core/leave";
import { Press } from "./Press";
import { T } from "./Text";

type Sheet = { id: number; node: ReactNode };
type ToastAction = { label: string; run(): void };
type Toast = { id: number; text: string; action?: ToastAction };

const useOverlay = create<{ sheet?: Sheet; toast?: Toast; /** Height of whatever floats at the bottom of the screen, so toasts stay clear of it. */ lift: number }>(() => ({ lift: 0 }));
// A sheet or an "Undo" would act on things that have been closed.
onLeave(() => useOverlay.setState({ sheet: undefined, toast: undefined }));
let ids = 0;

export const openSheet = (node: ReactNode) => useOverlay.setState({ sheet: { id: ++ids, node } });
export const closeSheet = () => useOverlay.setState({ sheet: undefined });
export const showToast = (text: string, action?: ToastAction) => useOverlay.setState({ toast: { id: ++ids, text, action } });
export const hideToast = () => useOverlay.setState({ toast: undefined });
export const setToastLift = (lift: number) => useOverlay.setState({ lift });

const ENTER = { duration: 280, easing: Easing.out(Easing.cubic) };
const LEAVE = { duration: 180, easing: Easing.in(Easing.quad) };
const FLING = 700;

/** Draws the open sheet above everything else. One at a time. */
export function SheetHost() {
  const sheet = useOverlay((s) => s.sheet);
  // The last one stays until it has slid away.
  const [shown, setShown] = useState<Sheet>();
  if (sheet && sheet !== shown) setShown(sheet);
  const c = useColors();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const open = useSharedValue(0);
  const drag = useSharedValue(0);
  const height = useSharedValue(window.height);
  const keyboard = useReanimatedKeyboardAnimation();

  useEffect(() => {
    if (sheet) {
      drag.set(0);
      open.set(withTiming(1, ENTER));
    } else {
      Keyboard.dismiss();
      open.set(
        withTiming(0, LEAVE, (finished) => {
          if (finished) scheduleOnRN(setShown, undefined);
        }),
      );
    }
  }, [sheet, open, drag]);

  useEffect(() => {
    if (!sheet) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      closeSheet();
      return true;
    });
    return () => sub.remove();
  }, [sheet]);

  const shade = useAnimatedStyle(() => ({ opacity: open.get() * interpolate(drag.get(), [0, height.get()], [1, 0.2]) }));
  const panel = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - open.get()) * height.get() + drag.get() + keyboard.height.get() }] }));

  const pull = Gesture.Pan()
    .onUpdate((e) => {
      drag.set(Math.max(0, e.translationY));
    })
    .onEnd((e) => {
      if (e.translationY > height.get() / 3 || e.velocityY > FLING) scheduleOnRN(closeSheet);
      else drag.set(withTiming(0, ENTER));
    });

  if (!shown) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={sheet ? "auto" : "none"}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.shade }, shade]}>
        <Pressable style={{ flex: 1 }} onPress={closeSheet} accessibilityLabel="Close" />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        onLayout={(e) => height.set(e.nativeEvent.layout.height)}
        style={[{ position: "absolute", left: 0, right: 0, bottom: 0, maxHeight: window.height * 0.86, backgroundColor: c.surface, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet }, panel]}
      >
        <GestureDetector gesture={pull}>
          <View style={{ height: 28, alignItems: "center", justifyContent: "center" }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: c.faint }} />
          </View>
        </GestureDetector>
        <ScrollView bounces={false} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: EDGE, paddingBottom: insets.bottom + 20 }}>
          <View key={shown.id}>{shown.node}</View>
        </ScrollView>
        {/* Keeps the paper colour behind the keyboard while it slides. */}
        <View style={{ position: "absolute", top: "100%", left: 0, right: 0, height: 400, backgroundColor: c.surface }} />
      </Animated.View>
    </View>
  );
}

const READ_MS = 3500;
const UNDO_MS = 7000;

/** A short line about what just happened, usually with a way to take it back. */
export function ToastHost() {
  const toast = useOverlay((s) => s.toast);
  const lift = useOverlay((s) => s.lift);
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { height } = useReanimatedKeyboardAnimation();
  const above = useAnimatedStyle(() => ({ transform: [{ translateY: height.get() }] }));
  useEffect(() => {
    if (!toast) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let gone = false;
    const enough = toast.action ? UNDO_MS : READ_MS;
    // Android knows whether someone asked for more time to act on a message.
    void AccessibilityInfo.getRecommendedTimeoutMillis(enough).then((ms) => {
      if (!gone) timer = setTimeout(hideToast, Math.max(enough, ms || 0));
    });
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [toast]);
  if (!toast) return null;
  return (
    <Animated.View pointerEvents="box-none" style={[{ position: "absolute", left: 16, right: 16, bottom: insets.bottom + 12 + lift }, above]}>
      <Animated.View
        key={toast.id}
        entering={SlideInDown.duration(220).easing(Easing.out(Easing.cubic))}
        exiting={SlideOutDown.duration(160)}
        accessibilityLiveRegion="polite"
        style={{ backgroundColor: c.ink, borderRadius: 16, minHeight: 50, paddingLeft: 18, paddingRight: 8, flexDirection: "row", alignItems: "center", gap: 8 }}
      >
        <T v="label" c="onInk" lines={2} style={{ flex: 1, paddingVertical: 14 }}>
          {toast.text}
        </T>
        {toast.action ? (
          <Press
            onPress={() => {
              toast.action!.run();
              hideToast();
            }}
            accessibilityLabel={toast.action.label}
            hitSlop={8}
            style={{ paddingHorizontal: 12, height: 40, justifyContent: "center" }}
          >
            <T v="label" c="onInk" style={{ fontWeight: "700" }}>
              {toast.action.label}
            </T>
          </Press>
        ) : null}
      </Animated.View>
    </Animated.View>
  );
}

export const appear = FadeIn.duration(180);
export const vanish = FadeOut.duration(140);
