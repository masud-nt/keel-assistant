import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Entry } from "@pa/shared";
import { shortTime } from "../util/dates";
import { colors } from "../ui/theme";

export function ItemRow({ item, onToggle, onOpen }: { item: Entry; onToggle(): void; onOpen(): void }) {
  return (
    <View style={s.row}>
      <Pressable onPress={onToggle} hitSlop={8} accessibilityLabel={`Complete ${item.title}`} style={s.box} />
      <Pressable style={{ flex: 1 }} onPress={onOpen}>
        <Text style={s.title}>{item.title}</Text>
        <Text style={s.meta}>
          {[item.kind, item.priority === "urgent" ? "urgent" : null, item.due_at ? `due ${shortTime(item.due_at)}` : null].filter(Boolean).join(" · ")}
        </Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.accent },
  title: { fontSize: 15, color: colors.text },
  meta: { fontSize: 12, color: colors.muted, marginTop: 2 },
});
