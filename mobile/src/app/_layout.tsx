import { Stack, useRouter, useSegments } from "expo-router";
import { useEffect } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ConfigProvider, useConfig } from "../config/ConfigContext";

function Gate() {
  const { ready, config } = useConfig();
  const segments = useSegments();
  const router = useRouter();
  useEffect(() => {
    if (ready && !config && segments[segments.length - 1] !== "settings") router.replace("/settings");
  }, [ready, config, segments, router]);
  return (
    <Stack>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="item/[id]" options={{ title: "Item" }} />
    </Stack>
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
