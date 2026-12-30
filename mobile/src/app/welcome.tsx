import { ScrollView, View } from "react-native";
import { router } from "expo-router";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStore } from "zustand";
import { home, session } from "../core/app";
import { clock } from "../data/format";
import { EDGE, radius, useColors } from "../theme/theme";
import { Button, Dot } from "../ui/Button";
import { openConfirm } from "../ui/confirm";
import { Icon } from "../ui/Icon";
import type { IconName } from "../ui/icons";
import { Mark } from "../ui/Mark";
import { T } from "../ui/Text";

/** The first page for someone new, and for someone whose session has ended. */
export default function WelcomeScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { expired, account } = useStore(session.store);
  const known = expired ? account?.user : undefined;
  const other = () =>
    openConfirm({
      title: `Remove ${known?.name}'s things from this phone?`,
      text: "Everything that reached the server stays safe there. Changes made here since this phone was last online are lost.",
      yes: "Remove and continue",
      danger: true,
      onYes: home.leave,
    });
  return (
    <ScrollView style={{ backgroundColor: c.paper }} showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: EDGE + 4, paddingTop: insets.top + 34, paddingBottom: insets.bottom + 20 }}>
      <Mark size={46} />
      <T v="display" style={{ marginTop: 26, fontSize: 36, lineHeight: 41, letterSpacing: -1.1 }}>
        {known ? `Welcome back, ${known.name.split(" ")[0]}.` : "Say it once.\nKeel remembers."}
      </T>
      <T c="ink2" style={{ marginTop: 12 }}>
        {known ? "You've been signed out. Sign in to go on where you were. What you saved is still on this phone." : "Tell it what's on your plate the way you'd tell a colleague. It sorts everything and brings it back when it matters."}
      </T>
      <View style={{ flex: 1, justifyContent: "center", paddingVertical: 30 }}>{known ? null : <Example />}</View>
      <View style={{ gap: 10 }}>
        {known ? (
          <>
            <Button kind="primary" label="Sign in" onPress={() => router.push("/sign-in")} testID="go-sign-in" />
            <Button kind="plain" label="Use another account" onPress={other} testID="other-account" />
          </>
        ) : (
          <>
            <Button kind="primary" label="Create an account" onPress={() => router.push("/sign-in?new=1")} testID="go-sign-up" />
            <Button label="I have an account" onPress={() => router.push("/sign-in")} testID="go-sign-in" />
          </>
        )}
      </View>
    </ScrollView>
  );
}

/** What Keel does, shown instead of described: a sentence goes in, sorted items come out. */
function Example() {
  const c = useColors();
  const row = (i: number, icon: IconName, title: string, when: string, hue: number, urgent = false) => (
    <Animated.View key={title} entering={FadeInDown.delay(900 + i * 260).duration(320)} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 }}>
      <Icon name={icon} size={19} c="ink3" />
      <T v="item" lines={1} style={{ flex: 1 }}>
        {title}
      </T>
      <T v="small" c={urgent ? "urgent" : "ink2"} num>
        {when}
      </T>
      <Dot color={c.hues[hue]} />
    </Animated.View>
  );
  return (
    <View style={{ gap: 12 }} accessible accessibilityLabel="Example: one sentence becomes a call for tomorrow at 3, an urgent bug to fix, and an idea">
      <Animated.View entering={FadeIn.delay(250).duration(400)} style={{ alignSelf: "flex-end", maxWidth: "88%", backgroundColor: c.field, borderRadius: 20, borderBottomRightRadius: 6, paddingHorizontal: 16, paddingVertical: 11 }}>
        <T>Call Karim about the contract tomorrow at 3. The checkout bug is urgent. And an idea: a weekly stock report.</T>
      </Animated.View>
      <View style={{ backgroundColor: c.surface, borderRadius: radius.card, paddingHorizontal: 16, paddingVertical: 8 }}>
        {row(0, "circle", "Call Karim", `Tomorrow, ${clock("15:00")}`, 0)}
        {row(1, "circle", "Fix the checkout bug", "Urgent", 2, true)}
        {row(2, "bulb", "Weekly stock report", "Idea", 1)}
      </View>
    </View>
  );
}
