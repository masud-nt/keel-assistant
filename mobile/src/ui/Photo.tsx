import { useContext, useState } from "react";
import { Modal, StatusBar, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Entry } from "@pa/shared";
import type { StoredPhoto } from "../api/client";
import { useCore } from "../core/context";
import { LockedContext } from "../lock/locked";
import { useColors } from "../theme/theme";
import { IconButton } from "./Button";
import { Press } from "./Press";
import { T } from "./Text";

export const fileOf = (e: Entry): StoredPhoto | undefined => {
  const f = e.attrs?.file as StoredPhoto | undefined;
  return f && typeof f.key === "string" ? f : undefined;
};

/** A stored photo. Tap to see it full size. */
export function Photo({ e, size, height, round = 14, onOpen }: { e: Entry; size: number; height?: number; round?: number; onOpen?: () => void }) {
  const c = useColors();
  const api = useCore().api();
  const file = fileOf(e);
  const [open, setOpen] = useState(false);
  if (!file) return null;
  const source = (key: string) => ({ uri: api.fileUrl(key), headers: api.authHeaders, cacheKey: key });
  return (
    <>
      <Press sink={0.98} accessibilityRole="imagebutton" accessibilityLabel={e.title} onPress={onOpen ?? (() => setOpen(true))}>
        <Image source={source(file.thumb_key ?? file.key)} recyclingKey={file.key} transition={120} cachePolicy="disk" contentFit="cover" style={{ width: size, height: height ?? size, borderRadius: round, backgroundColor: c.field }} />
      </Press>
      {open ? <Viewer title={e.title} source={source(file.key)} preview={source(file.thumb_key ?? file.key)} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

type Source = { uri: string; headers?: Record<string, string>; cacheKey?: string };
function Viewer({ title, source, preview, onClose }: { title: string; source: Source; preview: Source; onClose(): void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const locked = useContext(LockedContext);
  return (
    <Modal visible={!locked} animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <StatusBar barStyle="light-content" />
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        <Image source={source} placeholder={preview} placeholderContentFit="contain" contentFit="contain" cachePolicy="disk" style={{ width, height }} />
        <View style={{ position: "absolute", top: insets.top + 6, left: 8, right: 16, flexDirection: "row", alignItems: "center" }}>
          <View style={{ borderRadius: 22, backgroundColor: "rgba(255,255,255,0.9)" }}>
            <IconButton icon="close" label="Close photo" onPress={onClose} />
          </View>
          <T v="label" lines={1} style={{ color: "#fff", marginLeft: 12, flex: 1 }}>
            {title}
          </T>
        </View>
      </View>
    </Modal>
  );
}
