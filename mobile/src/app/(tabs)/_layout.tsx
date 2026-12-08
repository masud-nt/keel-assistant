import { Tabs } from "expo-router";
import { Text } from "react-native";
import { colors } from "../../ui/theme";

const tabIcon =
  (glyph: string) =>
  ({ focused }: { focused: boolean }) => <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.5 }}>{glyph}</Text>;

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: colors.accent, headerTitleStyle: { fontWeight: "700" } }}>
      <Tabs.Screen name="index" options={{ title: "Chat", tabBarIcon: tabIcon("💬") }} />
      <Tabs.Screen name="today" options={{ title: "Today", tabBarIcon: tabIcon("✅") }} />
      <Tabs.Screen name="settings" options={{ title: "Settings", tabBarIcon: tabIcon("⚙️") }} />
    </Tabs>
  );
}
