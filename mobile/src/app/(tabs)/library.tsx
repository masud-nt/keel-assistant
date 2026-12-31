import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { FlashList } from "@shopify/flash-list";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { search, type Entry } from "@pa/shared";
import { useCore, useData, useDay, useZone } from "../../core/context";
import { dayName, kindPlural } from "../../data/format";
import { EDGE, useColors } from "../../theme/theme";
import { Empty, Field, Section, type InputRef } from "../../ui/bits";
import { Chip, IconButton } from "../../ui/Button";
import { DOCK_SPACE, openAssistant } from "../../ui/Dock";
import { Icon } from "../../ui/Icon";
import { kindIcon } from "../../ui/icons";
import { ItemRow } from "../../ui/ItemRow";
import { Photo } from "../../ui/Photo";
import { useRows } from "../../ui/sheets";
import { T } from "../../ui/Text";

/** Kinds that have a place of their own elsewhere. */
const ELSEWHERE = new Set(["project", "preference", "thread"]);
const FIRST = ["note", "idea", "decision", "person", "image", "tool", "habit", "event", "task"];
const PAUSE = 400;
const COLUMNS = 3;

type Line = { type: "item"; key: string; e: Entry } | { type: "head"; key: string; title: string } | { type: "photos"; key: string; photos: Entry[] };

export default function LibraryScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { data, api } = useCore();
  const params = useLocalSearchParams<{ kind?: string; search?: string }>();
  const entries = useData((s) => s.entries);
  const zone = useZone();
  const today = useDay();
  const row = useRows();
  const input = useRef<InputRef>(null);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<string | undefined>(params.kind);
  const [near, setNear] = useState<{ query: string; ids: string[] }>({ query: "", ids: [] });
  const query = useDeferredValue(text.trim());

  // Opened again from somewhere else with another kind.
  const [asked, setAsked] = useState(params.kind);
  if (asked !== params.kind) {
    setAsked(params.kind);
    setKind(params.kind);
  }
  useEffect(() => {
    if (params.search) input.current?.focus();
  }, [params.search]);

  const all = useMemo(() => [...entries.values()].filter((e) => !e.deleted_at && !ELSEWHERE.has(e.kind)), [entries]);
  const kinds = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of all) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
    const place = (k: string) => (FIRST.includes(k) ? FIRST.indexOf(k) : FIRST.length);
    return [...counts.keys()].sort((a, b) => place(a) - place(b) || (a < b ? -1 : 1));
  }, [all]);

  // Words are matched on the phone at once. What only means the same comes a moment later, from the server.
  useEffect(() => {
    if (query.length < 3) return;
    let stale = false;
    const timer = setTimeout(() => {
      api()
        .nearest(query)
        .then((ids) => !stale && setNear({ query, ids }))
        .catch(() => {});
    }, PAUSE);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, api]);

  const lines = useMemo(() => {
    // Descriptions of types aren't things of their own. They have a filter for whoever wants to change them.
    const own = all.filter((e) => (kind ? e.kind === kind : e.kind !== "type"));
    const out: Line[] = [];
    const items = (list: Entry[]) => list.forEach((e) => out.push({ type: "item", key: e.id, e }));
    if (query) {
      const hits = search(own, query, { limit: 60 }).map((h) => h.entry);
      items(hits);
      const more = near.query === query ? near.ids.flatMap((id) => entries.get(id) ?? []).filter((e) => !e.deleted_at && !ELSEWHERE.has(e.kind) && (!kind || e.kind === kind) && !hits.includes(e)) : [];
      if (more.length) {
        out.push({ type: "head", key: "near", title: hits.length ? "Also about this" : "Close in meaning" });
        items(more);
      }
      return out;
    }
    const recent = [...own].sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
    if (kind === "image") {
      for (let i = 0; i < recent.length; i += COLUMNS) out.push({ type: "photos", key: recent[i].id, photos: recent.slice(i, i + COLUMNS) });
      return out;
    }
    let group = "";
    for (const e of recent.slice(0, 400)) {
      const name = dayName(zone.toLocal(e.updated_at).date, today);
      if (name !== group) out.push({ type: "head", key: `h-${name}`, title: name });
      group = name;
      out.push({ type: "item", key: e.id, e });
    }
    return out;
  }, [all, kind, query, near, entries, zone, today]);

  const cell = (width - EDGE * 2 - 8 * (COLUMNS - 1)) / COLUMNS;
  return (
    <View style={{ flex: 1, backgroundColor: c.paper, paddingTop: insets.top + 10 }}>
      <T v="display" style={{ paddingHorizontal: EDGE }}>
        Library
      </T>
      <View style={{ marginHorizontal: EDGE, marginTop: 14, height: 48, borderRadius: 16, backgroundColor: c.field, flexDirection: "row", alignItems: "center", paddingLeft: 14 }}>
        <Icon name="search" size={19} c="ink3" />
        <Field ref={input} testID="search" value={text} onChangeText={setText} placeholder="Search everything you told Keel" returnKeyType="search" autoCorrect={false} style={{ flex: 1, marginLeft: 10, height: 48 }} />
        {text ? <IconButton icon="close" size={18} label="Clear the search" onPress={() => setText("")} /> : null}
      </View>
      {kinds.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: EDGE, gap: 8, paddingVertical: 12 }}>
          <Chip label="All" on={!kind} onPress={() => setKind(undefined)} />
          {kinds.map((k) => (
            <Chip key={k} icon={kindIcon(k)} label={kindPlural(k)} on={k === kind} onPress={() => setKind(k === kind ? undefined : k)} testID={`kind-${k}`} />
          ))}
        </ScrollView>
      ) : null}
      <FlashList
        data={lines}
        keyExtractor={(l) => l.key}
        getItemType={(l) => l.type}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: EDGE, paddingBottom: insets.bottom + DOCK_SPACE }}
        showsVerticalScrollIndicator={false}
        onRefresh={() => void data.sync()}
        refreshing={false}
        renderItem={({ item: l }) =>
          l.type === "item" ? (
            <ItemRow {...row(l.e)} />
          ) : l.type === "head" ? (
            <Section title={l.title} style={{ marginTop: 10 }} />
          ) : (
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 8 }}>
              {l.photos.map((e) => (
                <Photo key={e.id} e={e} size={cell} onOpen={() => router.push({ pathname: "/item/[id]", params: { id: e.id } })} />
              ))}
            </View>
          )
        }
        ListEmptyComponent={
          query ? (
            <Empty icon="search" title={`Nothing about "${query}"`} text="Try another word, or ask Keel. It can look further than a search." action="Ask Keel" onAction={() => openAssistant({ compose: "1" })} />
          ) : (
            <Empty icon="library" title="Nothing here yet" text="Ideas, decisions, notes, people and photos collect here as you tell Keel about them." />
          )
        }
      />
    </View>
  );
}
