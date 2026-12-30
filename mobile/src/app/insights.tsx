import { useMemo, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { router } from "expo-router";
import { useData, useDay, useIndex, useZone } from "../core/context";
import { insightsOf, type Insights } from "../data/derive";
import { dayTitle, hoursAndMinutes, shortDate } from "../data/format";
import { bestWeekday, niceTop, tail, weeksOf } from "../insights/weeks";
import { EDGE, useColors } from "../theme/theme";
import { Empty, Section } from "../ui/bits";
import { Card, Dot } from "../ui/Button";
import { haptic } from "../ui/haptics";
import { goBack, Page } from "../ui/Page";
import { Press } from "../ui/Press";
import { T } from "../ui/Text";

const CHART = 148;
const PAD = 18;
/** Projects with a row of their own. The others share the last one. */
const ROWS = 8;

export default function InsightsScreen() {
  const zone = useZone();
  const today = useDay();
  const index = useIndex();
  const entries = useData((s) => s.entries);
  const data = useMemo(() => insightsOf(entries, index, today, zone), [entries, index, today, zone]);
  const focus = useMemo(() => [...entries.values()].reduce((n, e) => n + (!e.deleted_at && typeof e.attrs?.focus === "number" ? e.attrs.focus : 0), 0), [entries]);
  const best = useMemo(() => bestWeekday(data.days), [data]);

  if (!data.total) {
    return (
      <Page title="Insights">
        <Empty icon="chart" title="Nothing to show yet" text="Finish a few things, and you'll see here how your weeks look and where your time goes." action="Back to today" onAction={goBack} />
      </Page>
    );
  }
  const change = data.total - data.before;
  return (
    <Page title="Insights">
      <T v="display" num style={{ marginTop: 6 }}>
        {data.total} finished
      </T>
      <T c="ink2" num>
        in four weeks{data.before ? `, ${change === 0 ? "the same as" : `${Math.abs(change)} ${change > 0 ? "more" : "fewer"} than`} the four before` : ""}.
      </T>

      <Card style={{ marginTop: 20, padding: PAD }}>
        <Days data={data} />
      </Card>

      <Section title="Where it went" style={{ marginTop: 26 }} />
      <Shares data={data} />

      <Section title="Week by week" style={{ marginTop: 22 }} />
      <Weeks data={data} />

      <Section title="Good to know" style={{ marginTop: 22 }} />
      <View style={{ flexDirection: "row", gap: 12 }}>
        <Fact value={data.onTime.of ? `${Math.round((data.onTime.hit / data.onTime.of) * 100)}%` : "–"} text={data.onTime.of ? `on time, of ${data.onTime.of} with a deadline` : "nothing had a deadline"} />
        <Fact value={best ? best.name.slice(0, 3) : "–"} text={best ? `is your strongest day, ${best.average.toFixed(best.average % 1 ? 1 : 0)} on average` : "no strongest day yet"} />
      </View>
      {focus ? (
        <T c="ink2" num style={{ marginTop: 16 }}>
          {hoursAndMinutes(focus)} of focus so far.
        </T>
      ) : null}
    </Page>
  );
}

const Fact = ({ value, text }: { value: string; text: string }) => (
  <Card style={{ flex: 1, padding: 16 }}>
    <T v="title">{value}</T>
    <T v="small" c="ink2" style={{ marginTop: 2 }}>
      {text}
    </T>
  </Card>
);

/** Finished items per day, stacked by project. Tapping a day spells it out underneath. */
function Days({ data }: { data: Insights }) {
  const c = useColors();
  const { width } = useWindowDimensions();
  const index = useIndex();
  const entries = useData((s) => s.entries);
  const today = useDay();
  const lastBusy = data.days.reduce((at, d, i) => (d.count ? i : at), data.days.length - 1);
  const [picked, setPicked] = useState(lastBusy);
  const top = niceTop(Math.max(...data.days.map((d) => d.count)));
  const scale = 20;
  const slot = (width - EDGE * 2 - PAD * 2 - scale) / data.days.length;
  const bar = Math.min(24, slot - 2);
  const y = (n: number) => (n / top) * CHART;
  const hueOf = (id?: string) => (id ? c.hues[index.hueOf(id)] : c.faint);
  const day = data.days[picked];
  const nameOf = (id?: string) => (id ? (entries.get(id)?.title ?? "A project") : "No project");
  return (
    <View>
      <View style={{ minHeight: 40, marginBottom: 10 }}>
        <T v="label" num>
          {dayTitle(day.day, today)}: {day.count || "nothing"} finished
        </T>
        <T v="small" c="ink2" num lines={2}>
          {day.parts.map((p) => `${nameOf(p.projectId)} ${p.count}`).join(", ") || " "}
        </T>
      </View>
      <View style={{ height: CHART + 1 }}>
        {[top, top / 2].map((n) => (
          <View key={n} style={{ position: "absolute", left: 0, right: 0, bottom: y(n), flexDirection: "row", alignItems: "center" }}>
            <T v="tiny" c="ink3" num style={{ width: scale, marginBottom: -7 }}>
              {n}
            </T>
            <View style={{ flex: 1, height: 1, backgroundColor: c.line }} />
          </View>
        ))}
        <View style={{ position: "absolute", left: scale, right: 0, bottom: 0, height: 1, backgroundColor: c.faint }} />
        <View style={{ position: "absolute", left: scale, right: 0, bottom: 1, top: 0, flexDirection: "row", alignItems: "flex-end" }}>
          {data.days.map((d, i) => (
            <Press
              key={d.day}
              sink={1}
              accessibilityLabel={`${dayTitle(d.day, today)}: ${d.count} finished`}
              accessibilityState={{ selected: i === picked }}
              onPress={() => {
                haptic();
                setPicked(i);
              }}
              style={{ width: slot, height: CHART, justifyContent: "flex-end", alignItems: "center" }}
            >
              {i === picked ? <View style={{ position: "absolute", top: -4, bottom: 0, left: 0, right: 0, borderRadius: 4, backgroundColor: c.field }} /> : null}
              {/* The stack grows upwards, with a gap of paper between projects and only the very top rounded. */}
              {[...d.parts].reverse().map((p, j) => (
                <View key={p.projectId ?? "none"} style={{ width: bar, height: Math.max(3, y(p.count) - (j === d.parts.length - 1 ? 0 : 2)), marginBottom: j === d.parts.length - 1 ? 0 : 2, backgroundColor: hueOf(p.projectId), borderTopLeftRadius: j ? 0 : Math.min(4, bar / 2), borderTopRightRadius: j ? 0 : Math.min(4, bar / 2) }} />
              ))}
            </Press>
          ))}
        </View>
      </View>
      <View style={{ height: 18, marginLeft: scale, marginTop: 6 }}>
        {[0, 7, 14, 21].map((i) => (
          <T key={i} v="tiny" c="ink3" num style={{ position: "absolute", left: i * slot }}>
            {shortDate(data.days[i].day, today)}
          </T>
        ))}
        <T v="tiny" c="ink3" style={{ position: "absolute", right: 0 }}>
          Today
        </T>
      </View>
    </View>
  );
}

/** Finished items per project. Names and numbers are written out, so it also explains the colours above. */
function Shares({ data }: { data: Insights }) {
  const c = useColors();
  const index = useIndex();
  const { shown, rest } = tail(data.shares, ROWS);
  const most = Math.max(...data.shares.map((s) => s.count), rest);
  const rows = [
    ...shown.map((s) => ({ key: s.project?.id ?? "none", name: s.project?.title ?? "No project", id: s.project?.id, count: s.count, color: s.project ? c.hues[index.hueOf(s.project.id)] : c.faint })),
    ...(rest ? [{ key: "rest", name: "Other", id: undefined, count: rest, color: c.faint }] : []),
  ];
  return (
    <View style={{ gap: 14, marginTop: 4 }}>
      {rows.map((r) => {
        const body = (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Dot color={r.color} />
              <T v="label" lines={1} style={{ flex: 1 }}>
                {r.name}
              </T>
              <T v="label" c="ink2" num>
                {r.count}
              </T>
            </View>
            <View style={{ height: 8, marginTop: 7 }}>
              <View style={{ width: `${(r.count / most) * 100}%`, height: 8, backgroundColor: r.color, borderTopRightRadius: 4, borderBottomRightRadius: 4 }} />
            </View>
          </>
        );
        return r.id ? (
          <Press key={r.key} sink={0.99} accessibilityLabel={`${r.name}: ${r.count} finished`} onPress={() => router.push({ pathname: "/project/[id]", params: { id: r.id! } })}>
            {body}
          </Press>
        ) : (
          <View key={r.key}>{body}</View>
        );
      })}
    </View>
  );
}

function Weeks({ data }: { data: Insights }) {
  const today = useDay();
  const c = useColors();
  return (
    <View>
      {weeksOf(data.days)
        .reverse()
        .map((w, i) => (
          <View key={w.from} style={{ flexDirection: "row", minHeight: 42, alignItems: "center", borderTopWidth: i ? 1 : 0, borderTopColor: c.line }}>
            <T v="label" num style={{ flex: 1 }}>
              {i ? `${shortDate(w.from, today)} to ${shortDate(w.to, today)}` : "The last seven days"}
            </T>
            <T v="label" c="ink2" num>
              {w.count}
            </T>
          </View>
        ))}
    </View>
  );
}
