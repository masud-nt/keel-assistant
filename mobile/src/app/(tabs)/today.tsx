import { useCallback, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { useConfig } from "../../config/ConfigContext";
import { TodayView } from "../../screens/TodayView";

export default function TodayScreen() {
  const { api } = useConfig();
  const router = useRouter();
  const [signal, setSignal] = useState(0);
  useFocusEffect(useCallback(() => setSignal((n) => n + 1), []));
  return <TodayView api={api} onOpen={(id) => router.push(`/item/${id}`)} reloadSignal={signal} />;
}
