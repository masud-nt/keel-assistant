import { useRouter } from "expo-router";
import { useConfig } from "../../config/ConfigContext";
import { TodayView } from "../../screens/TodayView";

export default function TodayScreen() {
  const { api } = useConfig();
  const router = useRouter();
  return <TodayView api={api} onOpen={(id) => router.push(`/item/${id}`)} />;
}
