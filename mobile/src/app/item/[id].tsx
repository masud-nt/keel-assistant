import { useLocalSearchParams, useRouter } from "expo-router";
import { useConfig } from "../../config/ConfigContext";
import { ItemView } from "../../screens/ItemView";

export default function ItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useConfig();
  const router = useRouter();
  return <ItemView key={id} api={api} id={String(id)} onOpen={(other) => router.push(`/item/${other}`)} />;
}
