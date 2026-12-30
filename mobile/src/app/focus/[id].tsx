import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, ScrollView, View } from "react-native";
import { useIsFocused, useLocalSearchParams } from "expo-router";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { StatusBar } from "expo-status-bar";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { create } from "zustand";
import type { Entry } from "@pa/shared";
import { useActions } from "../../core/actions";
import { onLeave } from "../../core/leave";
import { useCore, useData, useIndex } from "../../core/context";
import { hoursAndMinutes } from "../../data/format";
import { advance, elapsed, left, pause, resume, start, type Session } from "../../focus/session";
import { stepsOf, withToggled } from "../../item/steps";
import { ringWhenFocusEnds, stopFocusRing } from "../../notify/focus";
import { dark } from "../../theme/colors";
import { EDGE } from "../../theme/theme";
import { Empty } from "../../ui/bits";
import { Dot } from "../../ui/Button";
import { haptic } from "../../ui/haptics";
import { Icon } from "../../ui/Icon";
import type { IconName } from "../../ui/icons";
import { goBack, Page } from "../../ui/Page";
import { Press } from "../../ui/Press";
import { T } from "../../ui/Text";

/** The running session outlives the page, so coming back finds it where it was. */
const useSession = create<{ session?: Session }>(() => ({}));
onLeave(() => useSession.setState({ session: undefined }));
const LENGTHS = [25, 50, 0];
const KEEP = "focus";

export default function FocusScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const e = useData((s) => s.entries.get(id));
  if (!e || e.deleted_at) {
    return (
      <Page>
        <Empty icon="focus" title="Not here any more" text="This was deleted, so there is nothing to focus on." action="Go back" onAction={goBack} />
      </Page>
    );
  }
  return <Focus key={id} e={e} />;
}

const two = (n: number) => String(n).padStart(2, "0");
function digits(ms: number): string {
  const s = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:${two(Math.floor((s % 3600) / 60))}` : Math.floor(s / 60)}:${two(s % 60)}`;
}

/** One thing, one clock. Always dark, so the rest of the day steps back. */
function Focus({ e }: { e: Entry }) {
  const insets = useSafeAreaInsets();
  const here = useIsFocused();
  const { edits, data } = useCore();
  const actions = useActions();
  const index = useIndex();
  const project = index.projectOf(e.id);
  const stored = useSession((s) => s.session);
  const session = stored?.id === e.id ? stored : undefined;
  const running = session?.since !== undefined;
  const [length, setLength] = useState(LENGTHS[0]);
  const [now, setNow] = useState(() => Date.now());
  const steps = stepsOf(e);

  const keep = useCallback((s: Session | undefined) => useSession.setState({ session: s }), []);
  /** Adds the minutes since last time to the item. */
  const log = useCallback(() => {
    const s = useSession.getState().session;
    if (s?.id !== e.id) return;
    const { session: next, minutes } = advance(s, Date.now());
    keep(next);
    const item = data.get().entries.get(e.id);
    if (minutes > 0 && item) edits.set(e.id, { attrs: { focus: (typeof item.attrs?.focus === "number" ? item.attrs.focus : 0) + minutes } });
  }, [data, edits, e.id, keep]);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    const sub = AppState.addEventListener("change", (state) => (state === "active" ? setNow(Date.now()) : log()));
    void activateKeepAwakeAsync(KEEP);
    return () => {
      clearInterval(timer);
      sub.remove();
      void deactivateKeepAwake(KEEP);
    };
  }, [running, log]);

  // Leaving the page stops the clock.
  useEffect(
    () => () => {
      log();
      const s = useSession.getState().session;
      if (s?.since !== undefined) keep(pause(s, Date.now()));
      stopFocusRing();
    },
    [log, keep],
  );

  const remaining = session && left(session, now);
  const over = remaining !== undefined && remaining <= 0;
  const rang = useRef(false);
  useEffect(() => {
    if (over && running && !rang.current) {
      rang.current = true;
      haptic("done");
    }
  }, [over, running]);

  const go = (s: Session) => {
    const at = Date.now();
    setNow(at);
    keep(s);
    const rest = left(s, at);
    if (rest !== undefined && rest > 0) ringWhenFocusEnds(at + rest, e.title);
  };
  const begin = () => {
    haptic("press");
    rang.current = false;
    go(start(e.id, length, Date.now()));
  };
  const toggle = () => {
    haptic("press");
    if (!session) return;
    if (running) {
      log();
      const s = useSession.getState().session;
      if (s) keep(pause(s, Date.now()));
      stopFocusRing();
    } else go(resume(session, Date.now()));
  };
  const finish = () => {
    log();
    keep(undefined);
    stopFocusRing();
    actions.toggle(e);
    goBack();
  };

  const spent = session ? elapsed(session, now) : 0;
  const share = session?.length ? Math.min(1, spent / (session.length * 60_000)) : 0;
  const shown = !session ? (length ? digits(length * 60_000) : "0:00") : remaining === undefined ? digits(spent) : digits(remaining > 0 ? remaining + 999 : remaining);
  const says = !session ? (length ? `Until ${hoursAndMinutes(length)} are up` : "As long as it takes") : !running ? "Paused" : over ? "Time is up. Stop here, or carry on." : remaining === undefined ? "So far" : "Left";
  const ink = { color: dark.ink };
  return (
    <View style={{ flex: 1, backgroundColor: dark.paper, paddingTop: insets.top + 4, paddingBottom: insets.bottom + 16 }}>
      {here ? <StatusBar style="light" /> : null}
      <View style={{ height: 52, paddingHorizontal: EDGE - 12, flexDirection: "row" }}>
        <Press onPress={goBack} accessibilityLabel="Close" testID="focus-close" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
          <Icon name="close" color={dark.ink2} />
        </Press>
      </View>
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: EDGE + 4, paddingBottom: 20 }} showsVerticalScrollIndicator={false}>
        <T v="title" lines={4} style={ink}>
          {e.title}
        </T>
        {project ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginTop: 7 }}>
            <Dot color={dark.hues[index.hueOf(project.id)]} />
            <T v="label" style={{ color: dark.ink2 }}>
              {project.title}
            </T>
          </View>
        ) : null}

        <View style={{ flex: 1, minHeight: 230, justifyContent: "center" }}>
          <T testID="focus-clock" num accessibilityRole="timer" style={{ color: over ? dark.urgent : dark.ink, fontWeight: "600", fontSize: 84, lineHeight: 92, letterSpacing: -3.5 }}>
            {over ? "+" : ""}
            {shown}
          </T>
          <T v="label" style={{ color: dark.ink2, marginTop: 2 }}>
            {says}
          </T>
          <View style={{ height: 30, marginTop: 20, justifyContent: "center" }}>
            <View style={{ height: 2, borderRadius: 1, backgroundColor: dark.line }} />
            <Animated.View style={{ position: "absolute", left: 0, height: 2, borderRadius: 1, backgroundColor: dark.ink, width: `${share * 100}%`, transitionProperty: "width", transitionDuration: 500, transitionTimingFunction: "linear" }} />
            {session?.length ? <Animated.View style={{ position: "absolute", left: `${share * 100}%`, marginLeft: -1, width: 2, height: 26, borderRadius: 1, backgroundColor: dark.ink, transitionProperty: "left", transitionDuration: 500, transitionTimingFunction: "linear" }} /> : null}
          </View>
        </View>

        {steps.length ? (
          <View style={{ marginTop: 8 }}>
            {steps.map((s, i) => (
              <Press
                key={`${i}-${s.t}`}
                sink={0.99}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: !!s.done }}
                accessibilityLabel={s.t}
                onPress={() => {
                  haptic(s.done ? "tick" : "done");
                  edits.set(e.id, { attrs: { steps: withToggled(steps, i) } });
                }}
                style={{ flexDirection: "row", gap: 12, minHeight: 44, alignItems: "center" }}
              >
                <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 1.8, borderColor: s.done ? dark.ink : dark.faint, backgroundColor: s.done ? dark.ink : "transparent", alignItems: "center", justifyContent: "center" }}>{s.done ? <Icon name="check" size={13} color={dark.paper} weight={3} /> : null}</View>
                <T style={{ flex: 1, color: s.done ? dark.ink3 : dark.ink, textDecorationLine: s.done ? "line-through" : "none" }}>{s.t}</T>
              </Press>
            ))}
          </View>
        ) : null}
      </ScrollView>

      <View style={{ paddingHorizontal: EDGE + 4, gap: 14 }}>
        {session ? null : (
          <View style={{ flexDirection: "row", gap: 8 }}>
            {LENGTHS.map((n) => (
              <Press
                key={n}
                accessibilityLabel={n ? `${n} minutes` : "Open-ended"}
                accessibilityState={{ selected: n === length }}
                onPress={() => {
                  haptic();
                  setLength(n);
                }}
                style={{ flex: 1, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: n === length ? dark.heroField : "transparent", borderWidth: 1, borderColor: n === length ? dark.heroField : dark.line }}
              >
                <T v="label" style={{ color: n === length ? dark.ink : dark.ink2 }}>
                  {n ? `${n} min` : "Open"}
                </T>
              </Press>
            ))}
          </View>
        )}
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Big main icon={!session ? "play" : running ? "pause" : "play"} label={!session ? "Start" : running ? "Pause" : "Carry on"} onPress={session ? toggle : begin} testID="focus-main" />
          {session ? <Big icon="check" label="Done" onPress={finish} testID="focus-done" /> : null}
        </View>
      </View>
    </View>
  );
}

function Big({ icon, label, onPress, main, testID }: { icon: IconName; label: string; onPress(): void; main?: boolean; testID: string }) {
  const front = main ? dark.onInk : dark.ink;
  return (
    <Press testID={testID} onPress={onPress} accessibilityLabel={label} style={{ flex: 1, height: 56, borderRadius: 28, flexDirection: "row", gap: 9, alignItems: "center", justifyContent: "center", backgroundColor: main ? dark.ink : dark.heroField }}>
      <Icon name={icon} size={19} color={front} weight={2.3} />
      <T v="item" style={{ color: front }}>
        {label}
      </T>
    </Press>
  );
}
