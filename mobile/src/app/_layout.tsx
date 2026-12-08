import { Tabs, useRouter, useSegments } from "expo-router";
import { useEffect } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ConfigProvider, useConfig } from "../config/ConfigContext";
import { colors } from "../ui/theme";

function Gate() {
  const { ready, config } = useConfig();
  const segments = useSegments();
  const router = useRouter();
  useEffect(() => {
    if (ready && !config && segments[0] !== "settings") router.replace("/settings");
  }, [ready, config, segments, router]);
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: colors.accent, headerTitleStyle: { fontWeight: "700" } }}>
      <Tabs.Screen name="index" options={{ title: "Chat" }} />
      <Tabs.Screen name="today" options={{ title: "Today" }} />
      <Tabs.Screen name="settings" options={{ title: "Settings" }} />
      <Tabs.Screen name="item/[id]" options={{ href: null, title: "Item" }} />
    </Tabs>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ConfigProvider>
        <Gate />
      </ConfigProvider>
    </SafeAreaProvider>
  );
}
