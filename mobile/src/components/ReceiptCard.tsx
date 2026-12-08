import { Pressable, Text, View, StyleSheet } from "react-native";
import { colors } from "../ui/theme";

type Props = { summary: string; state: "idle" | "undoing" | "undone" | "error"; error?: string; onUndo(): void };

export function ReceiptCard({ summary, state, error, onUndo }: Props) {
  if (!summary) return null;
  return (
    <View style={s.card}>
      <Text style={[s.summary, state === "undone" && s.struck]}>{summary}</Text>
      <View style={s.row}>
        {state === "idle" && (
          <Pressable onPress={onUndo} hitSlop={8}>
            <Text style={s.undo}>Undo</Text>
          </Pressable>
        )}
        {state === "undoing" && <Text style={s.muted}>Undoing…</Text>}
        {state === "undone" && <Text style={s.muted}>Undone</Text>}
        {state === "error" && <Text style={s.err}>{error ?? "Couldn't undo"}</Text>}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { marginTop: 6, padding: 10, borderRadius: 10, backgroundColor: "#EEF2FF", borderWidth: 1, borderColor: "#C7D2FE" },
  summary: { color: colors.text, fontSize: 14 },
  struck: { textDecorationLine: "line-through", color: colors.muted },
  row: { flexDirection: "row", marginTop: 6 },
  undo: { color: colors.accent, fontWeight: "700" },
  muted: { color: colors.muted },
  err: { color: colors.danger },
});
