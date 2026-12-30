import { View } from "react-native";
import type { Tick } from "../data/derive";
import { clock } from "../data/format";
import { useColors } from "../theme/theme";
import { T } from "./Text";

const HEIGHT = 30;
const two = (n: number) => String(n).padStart(2, "0");

/** The day at a glance: a line from morning to night, a mark for everything with a time, and where you are now. */
export function DayLine({ ticks, now, colorOf }: { ticks: Tick[]; /** Minutes since midnight. Left out for other days. */ now?: number; colorOf(id: string): string }) {
  const c = useColors();
  const minutes = [...ticks.map((t) => t.minute), ...(now === undefined ? [] : [now])];
  const start = Math.floor(Math.min(8 * 60, ...minutes) / 60) * 60;
  const end = Math.min(24 * 60, Math.ceil(Math.max(22 * 60, ...minutes) / 60) * 60);
  const x = (m: number) => `${(((m - start) / (end - start)) * 100).toFixed(2)}%` as const;
  const hours = [];
  for (let h = Math.ceil(start / 180) * 3; h * 60 <= end; h += 3) hours.push(h);
  const label = ticks.length ? `Day line: ${ticks.map((t) => `${t.title} at ${clock(`${two(Math.floor(t.minute / 60))}:${two(t.minute % 60)}`)}`).join(", ")}` : "Day line, nothing at a set time";
  return (
    <View accessible accessibilityLabel={label}>
      <View style={{ height: HEIGHT, justifyContent: "center" }}>
        <View style={{ position: "absolute", left: 0, right: 0, height: 2, borderRadius: 1, backgroundColor: c.line }} />
        {now === undefined ? null : <View style={{ position: "absolute", left: 0, width: x(now), height: 2, borderRadius: 1, backgroundColor: c.ink }} />}
        {ticks.map((t) => {
          const size = t.event ? { width: 5, height: 18, marginLeft: -2.5, borderRadius: 2.5 } : { width: 10, height: 10, marginLeft: -5, borderRadius: 5 };
          return <View key={t.id} style={[{ position: "absolute", left: x(t.minute), backgroundColor: t.done ? c.faint : colorOf(t.id), borderWidth: 0 }, size]} />;
        })}
        {now === undefined ? null : (
          <View style={{ position: "absolute", left: x(now), marginLeft: -4, alignItems: "center", width: 8, height: HEIGHT }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.ink, borderWidth: 2, borderColor: c.paper }} />
            <View style={{ width: 2, flex: 1, backgroundColor: c.ink, borderRadius: 1, marginTop: -1 }} />
          </View>
        )}
      </View>
      <View style={{ height: 14 }}>
        {hours.map((h) => (
          <T key={h} v="tiny" c="ink3" num center style={{ position: "absolute", left: x(h * 60), width: 44, marginLeft: h * 60 === start ? 0 : h * 60 >= end ? -44 : -22, textAlign: h * 60 === start ? "left" : h * 60 >= end ? "right" : "center" }}>
            {clock(`${two(h % 24)}:00`)}
          </T>
        ))}
      </View>
    </View>
  );
}
