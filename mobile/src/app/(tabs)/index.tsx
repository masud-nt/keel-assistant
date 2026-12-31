import { useMemo, useState } from "react";
import { RefreshControl, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import Animated, { FadeOut, LinearTransition } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStore } from "zustand";
import { dayDiff, isTracked, rhythmOf, trackerOf, weekdayOf, type Entry } from "@pa/shared";
import { useCore, useData, useDay, useIndex, useNow, useToday, useZone } from "../../core/context";
import { dayTicks, isOver, minuteOf, nextUp, NIGHT_ENDS, reviewOf, statusLine } from "../../data/derive";
import { shortDate } from "../../data/format";
import { askPermission, permission } from "../../notify/expo";
import { EDGE, useColors } from "../../theme/theme";
import { BriefCard, NextUpCard, PromptCard } from "../../today/cards";
import { Empty, Section } from "../../ui/bits";
import { Button, IconButton } from "../../ui/Button";
import { DayLine } from "../../ui/DayLine";
import { DOCK_SPACE, openAssistant } from "../../ui/Dock";
import { ItemRow } from "../../ui/ItemRow";
import { useRows } from "../../ui/sheets";
import { T } from "../../ui/Text";
import { TrackCard } from "../../track/TrackCard";

const LATE_SHOWN = 3;
const settle = LinearTransition.duration(220);
const leave = FadeOut.duration(140);

export default function TodayScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { data } = useCore();
  const { brief } = useLocalSearchParams<{ brief?: string }>();
  const zone = useZone();
  const now = useNow();
  const day = useDay();
  const today = useToday();
  const index = useIndex();
  const row = useRows();
  const prefs = useData((s) => s.prefs);
  const settings = useData((s) => s.settings);
  const entries = useData((s) => s.entries);
  const empty = entries.size === 0;
  const sync = useData((s) => s.sync.state);
  const pending = useData((s) => s.pending);
  const { allowed, canAsk } = useStore(permission);
  const [refreshing, setRefreshing] = useState(false);
  const [allLate, setAllLate] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const minute = minuteOf(zone.toLocal(now).time);
  const next = useMemo(() => nextUp(today.today, now, zone), [today.today, now, zone]);
  const over = today.today.filter((e) => isOver(e, now, zone));
  const rest = today.today.filter((e) => e !== next && !over.includes(e));
  const behind = [...over, ...today.done];
  const ticks = useMemo(() => dayTicks(today, zone), [today, zone]);
  const colorOf = (id: string) => {
    const p = index.projectOf(id);
    return p ? c.hues[index.hueOf(p.id)] : c.ink;
  };

  const review = reviewOf(now, zone, rhythmOf(settings).review);
  const evening = review.evening && review.day === day && prefs.reviewSeen !== day;
  const open = today.today.filter((e) => e.kind !== "event").length + today.overdue.length;
  const showBrief = !empty && (brief === "1" || (minute >= NIGHT_ENDS && minute < 14 * 60 && prefs.briefSeen !== day && open > 0));

  const closeBrief = () => {
    data.setPrefs({ briefSeen: day });
    // Opened from its notification, it would otherwise stay for as long as the page does.
    router.setParams({ brief: undefined });
  };

  const tracked = useMemo(() => {
    // A timer nobody stopped is no news the next day.
    const all = [...entries.values()].filter((e) => isTracked(e) && !(trackerOf(e) === "timer" && dayDiff(zone.toLocal(e.updated_at).date, day) > 0));
    const running = (e: Entry) => Number(trackerOf(e) === "timer");
    return all.sort((a, b) => running(b) - running(a) || (a.created_at < b.created_at ? -1 : 1));
  }, [entries, zone, day]);

  const list = (items: Entry[], done = false) =>
    items.map((e) => (
      <Animated.View key={e.id} layout={settle} exiting={leave}>
        <ItemRow {...row(e)} day={done ? "9999-12-31" : day} />
      </Animated.View>
    ));

  return (
    <Animated.ScrollView
      style={{ flex: 1, backgroundColor: c.paper }}
      contentContainerStyle={{ paddingTop: insets.top + 10, paddingHorizontal: EDGE, paddingBottom: insets.bottom + DOCK_SPACE }}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          progressViewOffset={insets.top}
          colors={[c.ink]}
          progressBackgroundColor={c.surface}
          onRefresh={async () => {
            setRefreshing(true);
            await data.sync();
            setRefreshing(false);
          }}
        />
      }
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
        <View style={{ flex: 1 }}>
          <T v="display">{weekdayOf(day)}</T>
          <T v="label" c="ink2" num style={{ marginTop: 1 }}>
            {shortDate(day, day)}. {statusLine(today, now, zone)}
          </T>
        </View>
        {sync === "offline" || sync === "error" ? <IconButton icon="cloudOff" size={20} label={pending ? `Offline, ${pending} changes waiting` : "Offline"} onPress={() => void data.sync()} /> : null}
        <IconButton icon="chart" label="Insights" onPress={() => router.push("/insights")} testID="open-insights" />
        <View style={{ marginRight: -10 }}>
          <IconButton icon="gear" label="Settings" onPress={() => router.push("/settings")} testID="open-settings" />
        </View>
      </View>
      <View style={{ marginTop: 14, marginBottom: 16 }}>
        <DayLine ticks={ticks} now={minute} colorOf={colorOf} />
      </View>

      <View style={{ gap: 12 }}>
        {showBrief ? <BriefCard onClose={closeBrief} /> : null}
        {evening && open + today.done.length > 0 ? (
          <PromptCard
            icon="moon"
            title="Wrap up the day"
            text={open ? `${open} still open. Two minutes to sort ${open === 1 ? "it" : "them"}.` : "Everything is done. See what tomorrow looks like."}
            action="Review"
            onPress={() => router.push("/review")}
            testID="open-review"
          />
        ) : null}
        {next ? (
          <Animated.View key={next.id} layout={settle}>
            <NextUpCard e={next} />
          </Animated.View>
        ) : null}
        {!empty && allowed === false && canAsk ? <PromptCard icon="bell" title="Let Keel remind you" text="Android has to allow notifications first." action="Allow" onPress={() => void askPermission()} testID="allow-reminders" /> : null}
      </View>

      {today.overdue.length ? (
        <>
          <Section title="Late" count={today.overdue.length} late action={evening ? undefined : "Sort out"} onAction={() => router.push("/review")} />
          {list(allLate ? today.overdue : today.overdue.slice(0, LATE_SHOWN))}
          {today.overdue.length > LATE_SHOWN && !allLate ? <Button small kind="plain" label={`Show ${today.overdue.length - LATE_SHOWN} more`} onPress={() => setAllLate(true)} /> : null}
        </>
      ) : null}
      {rest.length ? (
        <>
          <Section title={next ? "After that" : "Today"} count={rest.length} />
          {list(rest)}
        </>
      ) : null}

      {tracked.length ? (
        <>
          <Section title="Keeping track" />
          <View style={{ gap: 10 }}>
            {tracked.map((e) => (
              <TrackCard key={e.id} e={e} />
            ))}
          </View>
        </>
      ) : null}

      {empty ? (
        <Empty icon="reply" title="Tell Keel what's on your plate" text="Say or type it the way you'd tell a colleague. Tasks, meetings, ideas and decisions are sorted for you." action="Start talking" onAction={() => openAssistant({ compose: "1" })} />
      ) : !next && !rest.length && !today.overdue.length && !tracked.length ? (
        <Empty icon="sun" title={today.done.length ? "That's everything for today" : "Nothing planned today"} text={today.upcoming.length ? "Look ahead, or pull something forward." : "Tell Keel what's coming up, and it will show here on the day."} action="See the plan" onAction={() => router.navigate("/plan")} />
      ) : null}

      {behind.length ? (
        <>
          <Section title={over.length ? "Behind you" : "Done"} count={behind.length} action={showDone ? "Hide" : "Show"} onAction={() => setShowDone(!showDone)} />
          {showDone ? list(behind, true) : null}
        </>
      ) : null}
    </Animated.ScrollView>
  );
}
