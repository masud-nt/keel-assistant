import { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import Animated, { FadeIn, FadeInDown, LinearTransition } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { addDays, bucketise, isClosed, rhythmOf, timeOf, weekdayOf, type Buckets, type Entry } from "@pa/shared";
import { problemText } from "../assistant/problems";
import { useCore, useData, useDay, useIndex, useNow, useZone } from "../core/context";
import { dayTicks, reviewOf, spread } from "../data/derive";
import { clock, dayName, dueLabel } from "../data/format";
import { applyText, toActions, withSuggestions, withTheRest, type Choice, type Choices } from "../review/choices";
import { EDGE, radius, useColors } from "../theme/theme";
import { Empty, Rich, Rule, Section, Working } from "../ui/bits";
import { Button, Chip, Dot } from "../ui/Button";
import { DayLine } from "../ui/DayLine";
import { haptic } from "../ui/haptics";
import { ItemRow } from "../ui/ItemRow";
import { MonthGrid } from "../ui/MonthGrid";
import { closeSheet, openSheet, showToast } from "../ui/overlay";
import { goBack, Page } from "../ui/Page";
import { useRows } from "../ui/sheets";
import { T } from "../ui/Text";

/**
 * The end of the day: what got done, a new place for everything that didn't, and a look at tomorrow.
 * Opened earlier in the day it only deals with what is late.
 */
export default function ReviewScreen() {
  const { data } = useCore();
  const zone = useZone();
  const now = useNow();
  const entries = useData((s) => s.entries);
  const reviewTime = useData((s) => rhythmOf(s.settings).review);
  // Decided once: the page shouldn't change its mind while it is open, also when midnight passes.
  const [{ day, evening }] = useState(() => reviewOf(now, zone, reviewTime));
  const lists = useMemo(() => bucketise(entries.values(), day, zone), [entries, day, zone]);
  const [ids] = useState(() => [...lists.overdue, ...(evening ? lists.today.filter((e) => e.kind !== "event") : [])].map((e) => e.id));
  const [sorted, setSorted] = useState(ids.length === 0);

  // With everything sorted the review is over for today, however the page is left.
  useEffect(() => {
    if (sorted && evening) data.setPrefs({ reviewSeen: day });
  }, [sorted, evening, data, day]);
  if (sorted && !evening) return <Sorted onClose={goBack} />;
  return sorted ? <Tomorrow day={addDays(day, 1)} onClose={goBack} /> : <SortOut ids={ids} finished={lists.done} day={day} evening={evening} onDone={() => (evening ? setSorted(true) : goBack())} />;
}

/** @param day the day this is about, which past midnight is no longer today */
function SortOut({ ids, finished, day, evening, onDone }: { ids: string[]; finished: Buckets["done"]; day: string; evening: boolean; onDone(): void }) {
  const { assistant, edits } = useCore();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const zone = useZone();
  const today = useDay();
  const entries = useData((s) => s.entries);
  const items = useMemo(() => ids.flatMap((id) => entries.get(id) ?? []).filter((e) => !e.deleted_at && !isClosed(e)), [ids, entries]);
  const first = evening ? addDays(day, 1) : day;
  const [choices, setChoices] = useState<Choices>({});
  const [thinking, setThinking] = useState(true);
  const [words, setWords] = useState("");
  const start = useRef({ items, entries, first, today, zone });

  useEffect(() => {
    const s = start.current;
    const stop = new AbortController();
    const on = { today: s.today, first: s.first, zone: s.zone };
    const rest = (all: Choices) => withTheRest(all, s.items, spread(s.items, s.entries, addDays(s.first, -1), s.zone));
    assistant
      .ask(
        { mode: "plan" },
        (p) => {
          setChoices((mine) => withSuggestions(mine, s.items, p.actions, on));
          setWords(p.text);
        },
        stop.signal,
      )
      .catch((e: unknown) => {
        // The phone can spread things out by itself.
        if (!stop.signal.aborted) setWords(`${problemText(e)} These days are the emptiest ones.`);
      })
      .finally(() => {
        if (stop.signal.aborted) return;
        setChoices(rest);
        setThinking(false);
      });
    return () => stop.abort();
  }, [assistant]);

  const choose = (id: string, choice: Choice) => {
    haptic();
    setChoices((all) => ({ ...all, [id]: { ...choice, mine: true } }));
  };
  const apply = () => {
    const u = edits.act(toActions(items, choices));
    haptic("done");
    if (u.changes.length) showToast(applyText(items, choices, "done"), { label: "Undo", run: u.undo });
    onDone();
  };
  const ready = items.every((e) => choices[e.id]);
  return (
    <Page
      icon="close"
      title={evening ? "Evening review" : "Sort out"}
      bottom={16}
      footer={
        <View style={{ paddingHorizontal: EDGE, paddingTop: 10, paddingBottom: insets.bottom + 12 }}>
          <Button kind="primary" testID="review-apply" disabled={!ready} label={ready ? applyText(items, choices) : "Looking for good days"} onPress={apply} />
        </View>
      }
    >
      {evening && finished.length ? <Finished items={finished} /> : null}
      <Section title={evening ? "Still open" : "Late"} count={items.length} late={!evening} style={{ marginTop: evening ? 16 : 4 }} />
      {thinking || words ? (
        <View style={{ minHeight: 30, justifyContent: "center", marginBottom: 6 }}>{words ? <Rich text={words} v="body" c="ink2" /> : <Working />}</View>
      ) : null}
      {items.map((e, i) => (
        <Animated.View key={e.id} layout={LinearTransition.duration(200)}>
          {i ? <Rule /> : null}
          <OpenItem e={e} choice={choices[e.id]} first={first} onChoose={(x) => choose(e.id, x)} />
        </Animated.View>
      ))}
      {items.length ? null : (
        <View style={{ backgroundColor: c.surface, borderRadius: radius.card }}>
          <Empty icon="check" title="Nothing is open" text="Everything here has been dealt with." />
        </View>
      )}
    </Page>
  );
}

function Finished({ items }: { items: Entry[] }) {
  const row = useRows();
  const [all, setAll] = useState(false);
  return (
    <View>
      <T v="display" num style={{ marginTop: 6 }}>
        {items.length} finished
      </T>
      <T c="ink2" style={{ marginBottom: 6 }}>
        {items.length > 4 ? "A strong day." : "Off your mind."}
      </T>
      {(all ? items : items.slice(0, 3)).map((e) => (
        <ItemRow key={e.id} {...row(e, "9999-12-31")} />
      ))}
      {items.length > 3 && !all ? <Button small kind="plain" label={`Show ${items.length - 3} more`} onPress={() => setAll(true)} style={{ alignSelf: "flex-start" }} /> : null}
    </View>
  );
}

/** One unfinished item and where it could go. The filled chip is what will happen. */
function OpenItem({ e, choice, first, onChoose }: { e: Entry; choice?: Choice; first: string; onChoose(c: Choice): void }) {
  const c = useColors();
  const zone = useZone();
  const day = useDay();
  const index = useIndex();
  const project = index.projectOf(e.id);
  const due = dueLabel(e, day, zone);
  const days = [...new Set([first, addDays(first, 1), ...(choice?.do === "day" ? [choice.day] : [])])].sort();
  const other = () =>
    openSheet(
      <View>
        <T v="title" lines={2} style={{ marginTop: 2, marginBottom: 14 }}>
          {e.title}
        </T>
        <MonthGrid
          value={choice?.do === "day" ? choice.day : undefined}
          today={day}
          onPick={(picked) => {
            closeSheet();
            onChoose({ do: "day", day: picked });
          }}
        />
      </View>,
    );
  return (
    <View style={{ paddingVertical: 14 }} testID={`review-${e.id}`}>
      <View style={{ flexDirection: "row", gap: 12 }}>
        <T v="item" lines={3} style={{ flex: 1 }}>
          {e.title}
        </T>
        {due ? (
          <T v="label" num c={due.late ? "urgent" : "ink2"}>
            {due.text}
          </T>
        ) : null}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3, minHeight: 18 }}>
        {project ? <Dot color={c.hues[index.hueOf(project.id)]} size={8} /> : null}
        <T v="small" c="ink3" lines={1} style={{ flex: 1 }}>
          {[project?.title, choice?.mine ? undefined : choice?.why].filter(Boolean).join(" · ")}
        </T>
      </View>
      {choice ? (
        <Animated.View entering={FadeIn.duration(180)}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -EDGE, marginTop: 10 }} contentContainerStyle={{ paddingHorizontal: EDGE, gap: 8 }}>
            {days.map((d) => (
              <Chip key={d} label={dayName(d, day)} on={choice.do === "day" && choice.day === d} onPress={() => onChoose({ do: "day", day: d })} />
            ))}
            <Chip icon="calendar" label="Other" onPress={other} />
            <Chip icon="check" label="Done" on={choice.do === "done"} onPress={() => onChoose({ do: "done" })} />
            <Chip icon="close" label="Drop" on={choice.do === "drop"} onPress={() => onChoose({ do: "drop" })} />
          </ScrollView>
        </Animated.View>
      ) : (
        <View style={{ height: 46, justifyContent: "center" }}>
          <Working width={30} />
        </View>
      )}
    </View>
  );
}

/** The way out: tomorrow, ready. */
function Tomorrow({ day: tomorrow, onClose }: { day: string; onClose(): void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const zone = useZone();
  const index = useIndex();
  const row = useRows();
  const entries = useData((s) => s.entries);
  const items = useMemo(() => bucketise(entries.values(), tomorrow, zone).today, [entries, tomorrow, zone]);
  const ticks = useMemo(() => dayTicks({ today: items, done: [] }, zone), [items, zone]);
  const first = items.find((e) => timeOf(e, zone));
  const colorOf = (id: string) => {
    const p = index.projectOf(id);
    return p ? c.hues[index.hueOf(p.id)] : c.ink;
  };
  return (
    <Page
      icon="close"
      onBack={onClose}
      footer={
        <View style={{ paddingHorizontal: EDGE, paddingTop: 10, paddingBottom: insets.bottom + 12 }}>
          <Button kind="primary" label="Good night" onPress={onClose} testID="review-close" />
        </View>
      }
    >
      <Animated.View entering={FadeInDown.duration(260)}>
        <T v="display" style={{ marginTop: 6 }}>
          {weekdayOf(tomorrow)} is ready
        </T>
        <T c="ink2" num style={{ marginTop: 2, marginBottom: 18 }}>
          {items.length ? `${items.length} ${items.length === 1 ? "thing" : "things"}.${first ? ` ${first.title} at ${clock(timeOf(first, zone)!)}.` : ""}` : "Nothing planned. Enjoy it."}
        </T>
        {items.length ? <DayLine ticks={ticks} colorOf={colorOf} /> : null}
        <View style={{ marginTop: 14 }}>
          {items.map((e) => (
            <ItemRow key={e.id} {...row(e, tomorrow)} />
          ))}
        </View>
      </Animated.View>
    </Page>
  );
}

function Sorted({ onClose }: { onClose(): void }) {
  return (
    <Page icon="close" title="Sort out" onBack={onClose}>
      <Empty icon="check" title="Nothing is late" text="Everything has a day that is still to come." action="Back" onAction={onClose} />
    </Page>
  );
}
