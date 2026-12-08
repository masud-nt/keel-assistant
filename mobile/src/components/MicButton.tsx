import { Pressable, StyleSheet, Text } from "react-native";
import type { VoiceMode } from "../voice/useVoice";
import { colors } from "../ui/theme";

type Props = { mode: VoiceMode; onTap(): void; onHoldStart(): void; onHoldEnd(): void };

/** Tap = live dictation. Press and hold = record a longer note (transcribed on the server). */
export function MicButton({ mode, onTap, onHoldStart, onHoldEnd }: Props) {
  const active = mode !== "idle";
  const label = mode === "recording" ? "⏺" : mode === "transcribing" ? "…" : mode === "dictating" ? "◉" : "🎤";
  return (
    <Pressable
      accessibilityLabel={mode === "recording" ? "Release to stop recording" : "Microphone: tap to dictate, hold to record"}
      onPress={onTap}
      onLongPress={onHoldStart}
      delayLongPress={350}
      onPressOut={() => mode === "recording" && onHoldEnd()}
      style={[s.btn, active && s.active, mode === "recording" && s.recording]}
    >
      <Text style={s.label}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  btn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg },
  active: { backgroundColor: "#E0E7FF" },
  recording: { backgroundColor: "#FEE2E2" },
  label: { fontSize: 18 },
});
