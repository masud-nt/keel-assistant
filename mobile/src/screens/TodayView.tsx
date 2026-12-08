import { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import type { Entry } from "@pa/shared";
import type { Api, Today } from "../api/client";
import { ItemRow } from "../components/ItemRow";
import { friendlyError } from "../chat/errors";
import { colors, ui } from "../ui/theme";

type Props = {
  api: Pick<Api, "today" | "patchEntry"> | null;
  onOpen(id: string): void;
  /** Change this (e.g. on tab focus) to reload. */
  reloadSignal?: number;
};
const SECTIONS: Array<[keyof Omit<Today, "date">, string]> = [
  ["overdue", "Overdue"],
  ["today", "Today"],
  ["urgent", "Urgent"],
];

export function TodayView({ api, onOpen, reloadSignal }: Props) {
  const [data, setData] = useState<Today | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!api) return;
    setLoading(true);
    try {
      setData(await api.today());
      setError(null);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load, reloadSignal]);

  async function complete(section: keyof Omit<Today, "date">, item: Entry) {
    if (!api || !data) return;
    const before = data;
    setData({ ...data, [section]: data[section].filter((x) => x.id !== item.id) });
    try {
      await api.patchEntry(item.id, { status: "done" });
    } catch {
      setData(before);
      setError("Couldn't mark as done");
    }
  }

  const empty = data && SECTIONS.every(([k]) => data[k].length === 0);
  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.pad} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
      {data && <Text style={ui.muted}>{data.date}</Text>}
      {error && <Text style={{ color: colors.danger, marginTop: 8 }}>{error}</Text>}
      {empty && <Text style={[ui.muted, { marginTop: 24, textAlign: "center" }]}>Nothing due today 🎉</Text>}
      {data &&
        SECTIONS.map(([key, label]) =>
          data[key].length ? (
            <View key={key}>
              <Text style={ui.h2}>{label}</Text>
              {data[key].map((it) => (
                <ItemRow key={it.id} item={it} onToggle={() => complete(key, it)} onOpen={() => onOpen(it.id)} />
              ))}
            </View>
          ) : null,
        )}
    </ScrollView>
  );
}
