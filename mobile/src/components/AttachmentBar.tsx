import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { PendingImage } from "../media/useAttachments";
import { colors } from "../ui/theme";

export function AttachmentBar({ items, onRemove }: { items: PendingImage[]; onRemove(i: number): void }) {
  if (!items.length) return null;
  return (
    <ScrollView horizontal style={{ marginBottom: 6 }} contentContainerStyle={{ gap: 6 }}>
      {items.map((it, i) => (
        <View key={`${it.picked.uri}-${i}`}>
          <Image source={{ uri: it.thumb.uri }} style={s.thumb} />
          <Pressable style={s.x} onPress={() => onRemove(i)} accessibilityLabel="Remove photo">
            <Text style={{ color: "#fff", fontSize: 12 }}>✕</Text>
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

export function PhotoButtons({ onCamera, onLibrary }: { onCamera(): void; onLibrary(): void }) {
  return (
    <>
      <Pressable style={s.btn} onPress={onCamera} accessibilityLabel="Take photo">
        <Text style={{ fontSize: 18 }}>📷</Text>
      </Pressable>
      <Pressable style={s.btn} onPress={onLibrary} accessibilityLabel="Attach from gallery">
        <Text style={{ fontSize: 18 }}>🖼</Text>
      </Pressable>
    </>
  );
}

const s = StyleSheet.create({
  thumb: { width: 56, height: 56, borderRadius: 8, backgroundColor: colors.border },
  x: { position: "absolute", top: -4, right: -4, backgroundColor: "#111827", width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  btn: { width: 36, height: 40, alignItems: "center", justifyContent: "center" },
});
