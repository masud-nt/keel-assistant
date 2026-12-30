import { Platform } from "react-native";
import * as Haptics from "expo-haptics";

type Feel = "tick" | "done" | "warn" | "press";
const ANDROID: Record<Feel, Haptics.AndroidHaptics> = {
  tick: Haptics.AndroidHaptics.Segment_Tick,
  done: Haptics.AndroidHaptics.Confirm,
  warn: Haptics.AndroidHaptics.Reject,
  press: Haptics.AndroidHaptics.Context_Click,
};

let on = true;
export const setHaptics = (enabled: boolean) => void (on = enabled);

export function haptic(feel: Feel = "tick"): void {
  if (!on) return;
  const run = Platform.OS === "android" ? Haptics.performAndroidHapticsAsync(ANDROID[feel]) : feel === "tick" ? Haptics.selectionAsync() : Haptics.impactAsync();
  void run.catch(() => {});
}
