import { useMemo, useState } from "react";
import { View } from "react-native";
import { addDays, weekdayIndex, type Entry, type Zone, dayOf, isActionable, isClosed } from "@pa/shared";
import { useData, useZone } from "../core/context";
import { shortDate } from "../data/format";
import { useColors } from "../theme/theme";
import { IconButton } from "./Button";
import { haptic } from "./haptics";
import { Press } from "./Press";
import { T } from "./Text";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const LETTERS = ["S", "M", "T", "W", "T", "F", "S"];

export function loadPerDay(entries: Iterable<Entry>, zone: Zone): Map<string, number> {
  const load = new Map<string, number>();
  for (const e of entries) {
    if (!isActionable(e) || isClosed(e)) continue;
    const day = dayOf(e, zone);
    if (day) load.set(day, (load.get(day) ?? 0) + 1);
  }
  return load;
}

const shiftMonth = (month: string, by: number): string => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

/** A month to pick a day from. Dots show how full each day already is. */
export function MonthGrid({ value, today, onPick }: { value?: string; today: string; onPick(day: string): void }) {
  const c = useColors();
  const zone = useZone();
  const entries = useData((s) => s.entries);
  const load = useMemo(() => loadPerDay(entries.values(), zone), [entries, zone]);
  const [month, setMonth] = useState((value && value > today ? value : today).slice(0, 7));
  const first = `${month}-01`;
  const lead = weekdayIndex(first);
  const length = Number(addDays(`${shiftMonth(month, 1)}-01`, -1).slice(8));
  const cells = [...Array<null>(lead).fill(null), ...Array.from({ length }, (_, i) => addDays(first, i))];
  while (cells.length % 7) cells.push(null);
  const [y, m] = month.split("-").map(Number);
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 4 }}>
        <T v="heading" style={{ flex: 1 }}>
          {MONTHS[m - 1]} {y}
        </T>
        <IconButton icon="back" label="Previous month" size={19} disabled={month <= today.slice(0, 7)} onPress={() => setMonth(shiftMonth(month, -1))} />
        <IconButton icon="arrowRight" label="Next month" size={19} onPress={() => setMonth(shiftMonth(month, 1))} />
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
          {cells.slice(w * 7, w * 7 + 7).map((day, i) => {
            if (!day) return <View key={i} style={{ flex: 1 }} />;
            const chosen = day === value;
            const past = day < today;
            const n = Math.min(3, Math.ceil((load.get(day) ?? 0) / 2));
            return (
              <Press
                key={day}
                testID={`day-${day}`}
                disabled={past}
                accessibilityLabel={`${shortDate(day, today)}, ${load.get(day) ?? 0} planned`}
                onPress={() => {
                  haptic();
                  onPick(day);
                }}
                style={{ flex: 1, height: 44, alignItems: "center", justifyContent: "center" }}
              >
                <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: chosen ? c.ink : "transparent", borderWidth: day === today && !chosen ? 1.5 : 0, borderColor: c.faint }}>
                  <T v="label" num c={chosen ? "onInk" : "ink"}>
                    {Number(day.slice(8))}
                  </T>
                  <View style={{ flexDirection: "row", gap: 2, height: 3, marginTop: 2 }}>
                    {Array.from({ length: past ? 0 : n }, (_, j) => (
                      <View key={j} style={{ width: 3, height: 3, borderRadius: 1.5, backgroundColor: chosen ? c.onInk : c.ink3 }} />
                    ))}
                  </View>
                </View>
              </Press>
            );
          })}
        </View>
      ))}
    </View>
  );
}
