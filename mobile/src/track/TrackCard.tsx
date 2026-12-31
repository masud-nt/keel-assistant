import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import {
  isClosed, addProgress, addToLog, amount, checkStreak, clockOf, counterDays, logTotals, markCheck, marksOn, pauseTimer, progressNow, resumeTimer, slip, startTimer, timerLeft, trackerOf, weekdayOf, addDays,
  type Check, type Counter, type Entry, type Log, type Mark, type Progress, type Timer,
} from "@pa/shared";
import { useCore, useDay, useNow, useZone } from "../core/context";
import { clock } from "../data/format";
import { radius, useColors } from "../theme/theme";
import { Field } from "../ui/bits";
import { Button, IconButton } from "../ui/Button";
import { haptic } from "../ui/haptics";
import { Icon } from "../ui/Icon";
import { showToast } from "../ui/overlay";
import { Press } from "../ui/Press";
import { T } from "../ui/Text";

/** The clock by the second, for as long as something on screen runs. */
function useSeconds(running: boolean): Date {
  const { data } = useCore();
  const [now, setNow] = useState(() => data.now());
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(data.now()), 500);
    return () => clearInterval(timer);
  }, [running, data]);
  return now;
}

/** Changes what goes on, with a way back. */
function useTrack(e: Entry) {
  const { edits } = useCore();
  return (attrs: Entry["attrs"], said?: string) => {
    haptic("done");
    // Going on with something that was over opens it again.
    const u = edits.set(e.id, { attrs, ...(isClosed(e) ? { status: null } : {}) });
    if (said) showToast(said, { label: "Undo", run: u.undo });
  };
}

/** Something that goes on, drawn live. `page` leaves out the title, which its own page already has. */
export function TrackCard({ e, page }: { e: Entry; page?: boolean }) {
  const c = useColors();
  const kind = trackerOf(e);
  if (!kind) return null;
  const Body = { timer: TimerBody, counter: CounterBody, check: CheckBody, log: LogBody, progress: ProgressBody }[kind];
  return (
    <View testID={`track-${e.id}`} style={{ backgroundColor: c.surface, borderRadius: radius.card, padding: 18 }}>
      {page ? null : (
        <Press sink={0.99} accessibilityLabel={e.title} onPress={() => router.push({ pathname: "/item/[id]", params: { id: e.id } })} style={{ flexDirection: "row", alignItems: "center", marginBottom: 6 }}>
          <T v="label" c="ink2" lines={1} style={{ flex: 1 }}>
            {e.title}
          </T>
          <Icon name="chevronRight" size={16} c="faint" />
        </Press>
      )}
      <Body e={e} />
    </View>
  );
}

const Big = ({ children, hot }: { children: string; hot?: boolean }) => (
  <T v="display" num c={hot ? "urgent" : "ink"} style={{ fontSize: 44, lineHeight: 52, letterSpacing: -1.4 }}>
    {children}
  </T>
);

function TimerBody({ e }: { e: Entry }) {
  const { data, edits } = useCore();
  const c = useColors();
  const track = useTrack(e);
  const t = e.attrs!.timer as Timer;
  const seen = useSeconds(!!t.end && e.status !== "done");
  // The state lags behind right after a change. An end that is further away than the whole time can't be.
  const left = Math.min(timerLeft(t, seen), Math.max(t.secs, t.left ?? 0));
  const over = !left && !!t.end;
  const buzzed = useRef(over);
  useEffect(() => {
    if (over && !buzzed.current) haptic("warn");
    buzzed.current = over;
  }, [over]);
  return (
    <View>
      <Big hot={over}>{over ? "Time's up" : clockOf(left)}</Big>
      <View style={{ height: 5, borderRadius: 3, backgroundColor: c.field, marginTop: 10, overflow: "hidden" }}>
        <View style={{ height: 5, borderRadius: 3, width: `${Math.round((1 - left / t.secs) * 100)}%`, backgroundColor: over ? c.urgent : c.ink }} />
      </View>
      <View style={{ flexDirection: "row", gap: 8, marginTop: 16 }}>
        {over ? (
          <Button small kind="primary" icon="retry" label="Again" testID="timer-again" onPress={() => track({ timer: startTimer(t.secs, data.now()) })} />
        ) : (
          <Button small kind="primary" icon={t.end ? "pause" : "play"} label={t.end ? "Pause" : "Go on"} testID="timer-pause" onPress={() => track({ timer: t.end ? pauseTimer(t, data.now()) : resumeTimer(t, data.now()) })} />
        )}
        <Button small label="+1 min" testID="timer-more" onPress={() => track({ timer: { ...startTimer(timerLeft(t, data.now()) + 60, data.now()), secs: Math.max(t.secs, left + 60) } })} />
        <Button small label={over ? "Done" : "Stop"} testID="timer-stop" onPress={() => { haptic(); edits.done([e.id]); }} />
      </View>
    </View>
  );
}

function CounterBody({ e }: { e: Entry }) {
  const { data } = useCore();
  const track = useTrack(e);
  const now = useNow();
  const counter = e.attrs!.counter as Counter;
  const { days, best } = counterDays(counter, now);
  const hours = Math.floor((now.getTime() - Date.parse(counter.since)) / 3_600_000);
  return (
    <View>
      <Big>{days ? `${days} ${days === 1 ? "day" : "days"}` : `${Math.max(0, hours)} h`}</Big>
      <T v="small" c="ink3" num style={{ marginTop: 2 }}>
        Best: {best} {best === 1 ? "day" : "days"}
      </T>
      <Button small icon="retry" label="Start again" testID="counter-slip" onPress={() => track({ counter: slip(counter, data.now()) }, "Back to zero. Your best stays")} style={{ alignSelf: "flex-start", marginTop: 14 }} />
    </View>
  );
}

const NEXT: Record<string, Mark> = { null: 1, "1": 0, "0": null };

function CheckBody({ e }: { e: Entry }) {
  const c = useColors();
  const today = useDay();
  const track = useTrack(e);
  const check = e.attrs!.check as Check;
  const marks = marksOn(check, today);
  const streak = checkStreak(check, today);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
  return (
    <View>
      {check.slots.map((s, i) => {
        const m = marks[i];
        const name = s.name ? s.name[0].toUpperCase() + s.name.slice(1) : "Today";
        return (
          <Press
            key={i}
            testID={`slot-${i}`}
            sink={0.99}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: m === 1 }}
            accessibilityLabel={`${name}, ${m === 1 ? "done" : m === 0 ? "skipped" : "open"}`}
            onPress={() => track({ check: markCheck(check, today, i, NEXT[String(m)]) })}
            style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 46 }}
          >
            <View style={{ width: 25, height: 25, borderRadius: 9, borderWidth: m === null ? 1.8 : 0, borderColor: c.faint, backgroundColor: m === 1 ? c.ink : m === 0 ? c.field : "transparent", alignItems: "center", justifyContent: "center" }}>
              {m === 1 ? <Icon name="check" size={15} c="onInk" weight={2.8} /> : m === 0 ? <Icon name="close" size={14} c="ink3" weight={2.4} /> : null}
            </View>
            <T v="item" c={m === null ? "ink" : "ink3"} style={{ flex: 1 }}>
              {name}
            </T>
            <T v="small" c="ink3" num>
              {m === 0 ? "Skipped" : s.at ? clock(s.at) : ""}
            </T>
          </Press>
        );
      })}
      <View style={{ flexDirection: "row", alignItems: "center", marginTop: 12 }}>
        <View style={{ flex: 1, flexDirection: "row", gap: 4 }} accessibilityLabel={`${streak} days in a row`}>
          {days.map((day) => {
            const on = marksOn(check, day);
            const done = on.filter((m) => m === 1).length / on.length;
            return <View key={day} style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: done ? c.ink : c.line, opacity: done ? 0.35 + 0.65 * done : 1 }} />;
          })}
        </View>
        <T v="small" c="ink3" num>
          {streak > 1 ? `${streak} days in a row` : ""}
        </T>
      </View>
    </View>
  );
}

function LogBody({ e }: { e: Entry }) {
  const { data } = useCore();
  const c = useColors();
  const zone = useZone();
  const now = useNow();
  const track = useTrack(e);
  const log = e.attrs!.log as Log;
  const { today, week, days } = logTotals(log, now, zone);
  const [text, setText] = useState("");
  const most = Math.max(1, ...days.map((d) => d.sum));
  const value = Number.parseFloat(text.replace(",", "."));
  const add = () => {
    if (!Number.isFinite(value)) return;
    track({ log: addToLog(log, value, data.now()) }, `${amount(value)}${log.unit ? ` ${log.unit}` : ""} added`);
    setText("");
  };
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
        <View style={{ flex: 1 }}>
          <Big>{amount(week)}</Big>
          <T v="small" c="ink3" num>
            {[log.unit, "this week,", amount(today), "today"].filter(Boolean).join(" ")}
          </T>
        </View>
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 5 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {days.map((d) => (
            <View key={d.day} style={{ alignItems: "center", gap: 4 }}>
              <View style={{ width: 12, height: Math.max(3, (Math.max(0, d.sum) / most) * 44), borderRadius: 4, backgroundColor: d.sum ? c.ink : c.line }} />
              <T v="tiny" c="ink3">
                {weekdayOf(d.day)[0]}
              </T>
            </View>
          ))}
        </View>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14 }}>
        <View style={{ flex: 1, height: 42, borderRadius: radius.control, backgroundColor: c.field, justifyContent: "center", paddingHorizontal: 14 }}>
          <Field testID="log-value" value={text} onChangeText={setText} keyboardType="numeric" placeholder={log.unit || "Number"} onSubmitEditing={add} maxLength={12} />
        </View>
        <IconButton icon="plus" filled label="Add it" testID="log-add" disabled={!Number.isFinite(value)} onPress={add} />
      </View>
    </View>
  );
}

function ProgressBody({ e }: { e: Entry }) {
  const c = useColors();
  const today = useDay();
  const track = useTrack(e);
  const p = e.attrs!.progress as Progress;
  const now = progressNow(p, today);
  const step = (n: number) => track({ progress: addProgress(p, n, today) });
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View style={{ flex: 1 }}>
          <Big>{amount(now)}</Big>
          <T v="small" c="ink3" num>
            {`of ${amount(p.goal)}${p.unit ? ` ${p.unit}` : ""}${p.daily ? " today" : ""}${now >= p.goal ? ". Reached" : ""}`}
          </T>
        </View>
        {now ? <Button small kind="plain" label="−1" testID="progress-less" onPress={() => step(-1)} /> : null}
        <IconButton icon="plus" filled label="One more" testID="progress-more" onPress={() => step(1)} />
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: c.field, marginTop: 14, overflow: "hidden" }}>
        <View style={{ height: 6, borderRadius: 3, width: `${Math.min(100, Math.round((now / p.goal) * 100))}%`, backgroundColor: c.ink }} />
      </View>
    </View>
  );
}
