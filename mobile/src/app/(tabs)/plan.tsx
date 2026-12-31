import { useMemo, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { addDays, dayOf, trackerOf, weekdayIndex, type Entry } from "@pa/shared";
import { useCore, useData, useDay, useToday, useZone } from "../../core/context";
import { monthOf, weekLoad, type DayLoad } from "../../data/derive";
import { dayTitle } from "../../data/format";
import { EDGE, useColors } from "../../theme/theme";
import { Section, Segments } from "../../ui/bits";
import { MonthCalendar } from "../../ui/MonthCalendar";
import { TrackCard } from "../../track/TrackCard";
import { IconButton } from "../../ui/Button";
import { DOCK_SPACE } from "../../ui/Dock";
import { haptic } from "../../ui/haptics";
import { ItemRow } from "../../ui/ItemRow";
import { Press } from "../../ui/Press";
import { openNewItem, useRows } from "../../ui/sheets";
import { T } from "../../ui/Text";

const DAYS = 14;
type Line = { type: "day"; key: string; day: string; count: number } | { type: "head"; key: string; title: string; count: number } | { type: "item"; key: string; e: Entry; day?: string };

const VIEWS = [
  { value: "list", label: "List" },
  { value: "month", label: "Month" },
] as const;

export default function PlanScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { data } = useCore();
  const view = useData((s) => s.prefs.plan);
  return (
    <View style={{ flex: 1, backgroundColor: c.paper, paddingTop: insets.top + 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: EDGE }}>
        <T v="display" style={{ flex: 1 }}>
          Plan
        </T>
        <View style={{ width: 168 }}>
          <Segments<"list" | "month"> options={VIEWS} value={view} onChange={(plan) => data.setPrefs({ plan })} />
        </View>
      </View>
      {view === "month" ? <MonthView /> : <ListView />}
    </View>
  );
}

/** The month, and underneath it whatever is on the day that was tapped. */
function MonthView() {
  const insets = useSafeAreaInsets();
  const zone = useZone();
  const today = useDay();
  const entries = useData((s) => s.entries);
  const row = useRows();
  const [day, setDay] = useState(today);
  const list = useMemo(() => monthOf(entries, day.slice(0, 7), today, zone).get(day) ?? [], [entries, day, today, zone]);
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: EDGE, paddingTop: 16, paddingBottom: insets.bottom + DOCK_SPACE }} showsVerticalScrollIndicator={false}>
      <MonthCalendar day={day} today={today} onPick={setDay} />
      <View style={{ flexDirection: "row", alignItems: "center", marginTop: 16, minHeight: 44 }}>
        <T v="label" style={{ fontWeight: "600", flex: 1 }}>
          {dayTitle(day, today)}
        </T>
        <View style={{ marginRight: -11 }}>{day >= today ? <IconButton icon="plus" size={18} label={`Add to ${dayTitle(day, today)}`} onPress={() => openNewItem({ day })} /> : null}</View>
      </View>
      {list.length ? list.map((e) => (trackerOf(e) ? <View key={e.id} style={{ marginBottom: 10 }}><TrackCard e={e} /></View> : <ItemRow key={e.id} {...row(e, day)} />)) : <T c="ink3">Nothing on this day.</T>}
    </ScrollView>
  );
}

function ListView() {
  const insets = useSafeAreaInsets();
  const zone = useZone();
  const today = useDay();
  const entries = useData((s) => s.entries);
  const lists = useToday();
  const row = useRows();
  const ref = useRef<FlashListRef<Line>>(null);

  const week = useMemo(() => weekLoad(entries, today, DAYS, zone), [entries, today, zone]);
  const lines = useMemo(() => {
    const out: Line[] = [];
    const items = (key: string, list: Entry[], day?: string) => list.forEach((e) => out.push({ type: "item", key: `${key}-${e.id}`, e, day }));
    const upcoming = new Map<string, Entry[]>();
    const later: Entry[] = [];
    const horizon = addDays(today, DAYS);
    for (const e of lists.upcoming) {
      const day = dayOf(e, zone)!;
      if (day >= horizon) later.push(e);
      else upcoming.set(day, [...(upcoming.get(day) ?? []), e]);
    }
    if (lists.overdue.length) {
      out.push({ type: "head", key: "late", title: "Late", count: lists.overdue.length });
      items("late", lists.overdue);
    }
    for (const { day } of week) {
      const own = day === today ? lists.today : (upcoming.get(day) ?? []);
      out.push({ type: "day", key: day, day, count: own.length });
      items(day, own, day);
    }
    for (const [title, list] of [["Later", later], ["Waiting on someone", lists.waiting], ["No date", lists.someday]] as const) {
      if (!list.length) continue;
      out.push({ type: "head", key: title, title, count: list.length });
      items(title, list);
    }
    return out;
  }, [lists, week, today, zone]);

  const jump = (day: string) => {
    haptic();
    const index = lines.findIndex((l) => l.key === day);
    if (index >= 0) void ref.current?.scrollToIndex({ index, animated: true });
  };

  return (
    <View style={{ flex: 1 }}>
      <WeekStrip week={week} today={today} onPick={jump} />
      <FlashList
        ref={ref}
        data={lines}
        keyExtractor={(l) => l.key}
        getItemType={(l) => l.type}
        contentContainerStyle={{ paddingHorizontal: EDGE, paddingBottom: insets.bottom + DOCK_SPACE }}
        showsVerticalScrollIndicator={false}
        renderItem={({ item: l }) =>
          l.type === "item" ? (
            <ItemRow {...row(l.e, l.day)} />
          ) : l.type === "head" ? (
            <Section title={l.title} count={l.count} late={l.key === "late"} />
          ) : (
            <View style={{ flexDirection: "row", alignItems: "center", marginTop: 12, minHeight: 44 }}>
              <T v="label" style={{ fontWeight: "600" }} c={l.count || l.day === today ? "ink" : "ink3"}>
                {dayTitle(l.day, today)}
              </T>
              <T v="label" c="ink3" num style={{ marginLeft: 7, flex: 1 }}>
                {l.count || "free"}
              </T>
              <View style={{ marginRight: -11 }}>
                <IconButton icon="plus" size={18} label={`Add to ${dayTitle(l.day, today)}`} onPress={() => openNewItem({ day: l.day })} />
              </View>
            </View>
          )
        }
      />
    </View>
  );
}

const FULL = 7;
const LETTERS = ["S", "M", "T", "W", "T", "F", "S"];

/** Two weeks at a glance. The taller the bar, the fuller the day. */
function WeekStrip({ week, today, onPick }: { week: DayLoad[]; today: string; onPick(day: string): void }) {
  const c = useColors();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginTop: 10 }} contentContainerStyle={{ paddingHorizontal: EDGE - 5, paddingBottom: 6 }}>
      {week.map(({ day, items }) => {
        const n = Math.min(FULL, items.length);
        return (
          <Press key={day} testID={`strip-${day}`} onPress={() => onPick(day)} accessibilityLabel={`${dayTitle(day, today)}, ${items.length} planned`} style={{ width: 44, alignItems: "center", paddingVertical: 6 }}>
            <View style={{ height: 34, justifyContent: "flex-end" }}>
              <View style={{ width: 8, height: Math.max(3, (n / FULL) * 34), borderRadius: 4, backgroundColor: n >= FULL ? c.urgent : n ? c.ink : c.line }} />
            </View>
            <T v="tiny" c="ink3" style={{ marginTop: 7 }}>
              {LETTERS[weekdayIndex(day)]}
            </T>
            <T v="label" num c={day === today ? "ink" : "ink2"} style={day === today ? { fontWeight: "700" } : undefined}>
              {Number(day.slice(8))}
            </T>
          </Press>
        );
      })}
    </ScrollView>
  );
}
