import { useMemo, useState } from "react";
import { View } from "react-native";
import { addDays, weekdayIndex, type Entry } from "@pa/shared";
import { useData, useZone } from "../core/context";
import { monthOf, sortOf, type DaySort } from "../data/derive";
import { shortDate } from "../data/format";
import { useColors } from "../theme/theme";
import { IconButton } from "./Button";
import { haptic } from "./haptics";
import { Press } from "./Press";
import { T } from "./Text";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
const SORTS: Array<{ sort: DaySort; label: string }> = [
  { sort: "event", label: "Events" },
  { sort: "task", label: "Tasks" },
  { sort: "reminder", label: "Reminders" },
  { sort: "habit", label: "Habits" },
];

export const useSortColors = (): Record<DaySort, string> => {
  const c = useColors();
  return { event: c.hues[0], task: c.ink, reminder: c.hues[5], habit: c.hues[2] };
};

const shift = (month: string, by: number): string => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

/** A month at a glance: one dot for each sort of thing on a day. */
export function MonthCalendar({ day, today, onPick }: { day: string; today: string; onPick(day: string): void }) {
  const c = useColors();
  const zone = useZone();
  const colors = useSortColors();
  const entries = useData((s) => s.entries);
  const [month, setMonth] = useState(day.slice(0, 7));
  const days = useMemo(() => monthOf(entries, month, today, zone), [entries, month, today, zone]);
  const first = `${month}-01`;
  const length = Number(addDays(`${shift(month, 1)}-01`, -1).slice(8));
  const cells: Array<string | null> = [...Array<null>(weekdayIndex(first)).fill(null), ...Array.from({ length }, (_, i) => addDays(first, i))];
  while (cells.length % 7) cells.push(null);
  const [y, m] = month.split("-").map(Number);
  const go = (by: number) => {
    haptic();
    setMonth(shift(month, by));
  };
  const sorts = (list: Entry[] | undefined) => SORTS.filter(({ sort }) => list?.some((e) => sortOf(e) === sort));
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 2 }}>
        <Press sink={0.99} accessibilityLabel="Back to today" onPress={() => { setMonth(today.slice(0, 7)); onPick(today); }} style={{ flex: 1 }}>
          <T v="heading">
            {MONTHS[m - 1]} {y}
          </T>
        </Press>
        <IconButton icon="back" label="Previous month" size={19} onPress={() => go(-1)} testID="month-back" />
        <View style={{ marginRight: -11 }}>
          <IconButton icon="arrowRight" label="Next month" size={19} onPress={() => go(1)} testID="month-next" />
        </View>
      </View>
      <View style={{ flexDirection: "row" }}>
        {LETTERS.map((l, i) => (
          <T key={i} v="tiny" c="ink3" center style={{ flex: 1, paddingVertical: 6 }}>
            {l}
          </T>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <View key={w} style={{ flexDirection: "row" }}>
          {cells.slice(w * 7, w * 7 + 7).map((d, i) => {
            if (!d) return <View key={i} style={{ flex: 1 }} />;
            const on = d === day;
            const list = days.get(d);
            return (
              <Press key={d} testID={`cal-${d}`} accessibilityLabel={`${shortDate(d, today)}, ${list?.length ?? 0} planned`} accessibilityState={{ selected: on }} onPress={() => { haptic(); onPick(d); }} style={{ flex: 1, height: 50, alignItems: "center", justifyContent: "center" }}>
                <View style={{ width: 42, height: 44, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: on ? c.surface : "transparent", borderWidth: on ? 1.6 : d === today ? 1.4 : 0, borderColor: on ? c.ink : c.faint }}>
                  <T v="label" num c={d < today && !on ? "ink3" : "ink"} style={d === today ? { fontWeight: "700" } : undefined}>
                    {Number(d.slice(8))}
                  </T>
                  <View style={{ flexDirection: "row", gap: 3, height: 5, marginTop: 3 }}>
                    {sorts(list).map(({ sort }) => (
                      <View key={sort} testID={`dot-${d}-${sort}`} style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: colors[sort] }} />
                    ))}
                  </View>
                </View>
              </Press>
            );
          })}
        </View>
      ))}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 10 }}>
        {SORTS.map(({ sort, label }) => (
          <View key={sort} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors[sort] }} />
            <T v="tiny" c="ink3">
              {label}
            </T>
          </View>
        ))}
      </View>
    </View>
  );
}
