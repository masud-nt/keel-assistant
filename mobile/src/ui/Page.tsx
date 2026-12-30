import type { ReactNode } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EDGE, useColors } from "../theme/theme";
import { IconButton } from "./Button";
import { T } from "./Text";

export const goBack = () => (router.canGoBack() ? router.back() : router.replace("/"));

/** The bar at the top of every page that isn't a tab. */
export function TopBar({ title, right, icon = "back", onBack = goBack }: { title?: string; right?: ReactNode; icon?: "back" | "close"; onBack?: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: insets.top + 4, paddingHorizontal: EDGE - 12, height: insets.top + 56, flexDirection: "row", alignItems: "center", gap: 4 }}>
      <IconButton icon={icon} label="Back" onPress={onBack} testID="back" />
      <T v="heading" lines={1} style={{ flex: 1 }}>
        {title}
      </T>
      {right}
    </View>
  );
}

/** A page that scrolls under a top bar. Fields stay above the keyboard. */
export function Page({ title, right, children, footer, icon, onBack, bottom = 32 }: { title?: string; right?: ReactNode; children: ReactNode; footer?: ReactNode; icon?: "back" | "close"; onBack?: () => void; bottom?: number }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <TopBar title={title} right={right} icon={icon} onBack={onBack} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: EDGE, paddingBottom: insets.bottom + bottom }}>
        {children}
      </KeyboardAwareScrollView>
      {footer}
    </View>
  );
}
