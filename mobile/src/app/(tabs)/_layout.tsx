import { useEffect } from "react";
import { Tabs } from "expo-router/js-tabs";
import { useData } from "../../core/context";
import { useColors } from "../../theme/theme";
import { Dock } from "../../ui/Dock";
import { showToast } from "../../ui/overlay";

export default function TabsLayout() {
  const c = useColors();
  const refused = useData((s) => s.refused);
  useEffect(() => {
    if (refused) showToast("A change couldn't be saved, so it was taken back");
  }, [refused]);
  return (
    <Tabs tabBar={(props) => <Dock {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.paper }, freezeOnBlur: true, animation: "fade" }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="plan" />
      <Tabs.Screen name="projects" />
      <Tabs.Screen name="library" />
    </Tabs>
  );
}
