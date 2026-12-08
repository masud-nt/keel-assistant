import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { colors } from "../ui/theme";

type Props = {
  value: string;
  onChange(text: string): void;
  onSend(): void;
  sending: boolean;
  canSend: boolean;
  /** Extra controls (mic, photo buttons) rendered left of the input. */
  left?: ReactNode;
  /** Content above the input row (attachment chips, voice status). */
  top?: ReactNode;
};

export function Composer({ value, onChange, onSend, sending, canSend, left, top }: Props) {
  const [height, setHeight] = useState(40);
  return (
    <View style={s.wrap}>
      {top}
      <View style={s.row}>
        {left}
        <TextInput
          style={[s.input, { height: Math.min(140, Math.max(40, height)) }]}
          value={value}
          onChangeText={onChange}
          placeholder="Tell me anything…"
          multiline
          onContentSizeChange={(e) => setHeight(e.nativeEvent.contentSize.height + 12)}
        />
        <Pressable style={[s.send, (!canSend || sending) && s.disabled]} onPress={onSend} disabled={!canSend || sending} accessibilityLabel="Send">
          <Text style={s.sendText}>{sending ? "…" : "➤"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card, padding: 8 },
  row: { flexDirection: "row", alignItems: "flex-end", gap: 6 },
  input: { flex: 1, backgroundColor: colors.bg, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, fontSize: 16, color: colors.text },
  send: { backgroundColor: colors.accent, width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  disabled: { opacity: 0.4 },
  sendText: { color: colors.accentText, fontSize: 18 },
});
