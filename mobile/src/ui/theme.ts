import { StyleSheet } from "react-native";

export const colors = {
  bg: "#F7F7F8",
  card: "#FFFFFF",
  text: "#111827",
  muted: "#6B7280",
  border: "#E5E7EB",
  accent: "#4F46E5",
  accentText: "#FFFFFF",
  danger: "#B91C1C",
  ok: "#047857",
  userBubble: "#4F46E5",
  botBubble: "#FFFFFF",
};

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  pad: { padding: 16 },
  card: { backgroundColor: colors.card, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: colors.border },
  label: { fontSize: 13, color: colors.muted, marginBottom: 6, marginTop: 12 },
  input: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.text },
  button: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 12, alignItems: "center", marginTop: 12 },
  buttonText: { color: colors.accentText, fontSize: 16, fontWeight: "600" },
  ghostButton: { borderRadius: 10, paddingVertical: 12, alignItems: "center", marginTop: 8, borderWidth: 1, borderColor: colors.border },
  ghostText: { color: colors.text, fontSize: 16 },
  h1: { fontSize: 20, fontWeight: "700", color: colors.text },
  h2: { fontSize: 15, fontWeight: "700", color: colors.text, marginTop: 16, marginBottom: 8 },
  body: { fontSize: 15, color: colors.text },
  muted: { fontSize: 13, color: colors.muted },
});
