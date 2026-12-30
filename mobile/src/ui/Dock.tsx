import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useData, useDraft } from "../core/context";
import { EDGE, useColors } from "../theme/theme";
import { Working } from "./bits";
import { IconButton } from "./Button";
import { haptic } from "./haptics";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
import { setToastLift } from "./overlay";
import { Press } from "./Press";
import { openNewItem } from "./sheets";
import { T } from "./Text";

const TABS: Record<string, { label: string; icon: IconName }> = {
  index: { label: "Today", icon: "list" },
  plan: { label: "Plan", icon: "calendarDays" },
  projects: { label: "Projects", icon: "layers" },
  library: { label: "Library", icon: "library" },
};
const BAR = 56;
const TALK = 54;
/** How much room lists leave at the bottom, on top of the safe area. */
export const DOCK_SPACE = BAR + TALK + 36;

export const openAssistant = (params: { compose?: "1"; voice?: "1"; focus?: string } = {}) => router.push({ pathname: "/assistant", params });

/** The four places, and above them the one thing that is always within reach: telling Keel something. */
export function Dock({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    setToastLift(BAR + TALK + 18);
    return () => setToastLift(0);
  }, []);
  return (
    <View style={{ position: "absolute", left: 0, right: 0, bottom: 0 }} pointerEvents="box-none">
      <TalkBar />
      <View style={{ height: BAR + insets.bottom, paddingBottom: insets.bottom, flexDirection: "row", backgroundColor: c.paper, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }}>
        {state.routes.map((route, i) => {
          const tab = TABS[route.name];
          if (!tab) return null;
          const on = state.index === i;
          return (
            <Press
              key={route.key}
              testID={`tab-${route.name}`}
              sink={0.94}
              accessibilityRole="tab"
              accessibilityLabel={tab.label}
              accessibilityState={{ selected: on }}
              onPress={() => {
                const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
                if (on || event.defaultPrevented) return;
                haptic();
                navigateToTab(route.key);
              }}
              style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 3 }}
            >
              <Icon name={tab.icon} size={22} c={on ? "ink" : "ink3"} weight={on ? 2.3 : 1.8} />
              <T v="tiny" c={on ? "ink" : "ink3"} style={on ? { fontWeight: "600" } : undefined}>
                {tab.label}
              </T>
            </Press>
          );
        })}
      </View>
    </View>
  );
}

/** On a project's or an item's page it is about that, and says so. */
export function TalkBar({ about }: { about?: { id: string; title: string; project?: boolean } }) {
  const c = useColors();
  const focus = about ? { focus: about.id } : {};
  const answering = !!useDraft();
  const waiting = useData((s) => {
    let n = 0;
    for (const m of s.messages.values()) if (m.state === "queued") n++;
    return n;
  });
  return (
    <View style={{ marginHorizontal: EDGE - 4, marginBottom: 10, height: TALK, borderRadius: TALK / 2, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, flexDirection: "row", alignItems: "center", paddingLeft: 5, paddingRight: 5, elevation: 5, shadowColor: "#0B0D10", shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } }}>
      <IconButton icon="plus" label="Add an item by hand" onPress={() => openNewItem(about?.project ? { project: about.id } : {})} testID="dock-add" />
      <Press testID="dock-talk" sink={0.99} accessibilityLabel="Tell Keel something" onPress={() => openAssistant({ compose: "1", ...focus })} style={{ flex: 1, height: TALK, justifyContent: "center", paddingLeft: 2 }}>
        {answering ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Working width={34} />
            <T c="ink2">Sorting that out</T>
          </View>
        ) : (
          <T c="ink3" lines={1}>
            {about ? `Tell Keel about ${about.title}` : waiting ? `${waiting} waiting to be read` : "Tell Keel anything"}
          </T>
        )}
      </Press>
      <IconButton icon="mic" label="Talk to Keel" filled onPress={() => openAssistant({ voice: "1", ...focus })} testID="dock-mic" />
    </View>
  );
}
