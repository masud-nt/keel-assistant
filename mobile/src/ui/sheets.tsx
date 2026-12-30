import { useCallback, useState, type ReactNode } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { addDays, canonicalRepeat, dayOf, isActionable, isClosed, parseRepeat, weekdayIndex, type Entry, type Priority } from "@pa/shared";
import { useActions } from "../core/actions";
import { useCore, useData, useDay, useIndex, useNow, useZone } from "../core/context";
import { nextSlot } from "../data/derive";
import { clock, dayName, repeatLabel, whenLabel } from "../data/format";
import { useColors } from "../theme/theme";
import { Field, MenuRow, Rule, Segments } from "./bits";
import { Button, Chip, Dot } from "./Button";
import { haptic } from "./haptics";
import { Icon } from "./Icon";
import type { ItemRowProps } from "./ItemRow";
import { MonthGrid } from "./MonthGrid";
import { closeSheet, openSheet, showToast } from "./overlay";
import { Press } from "./Press";
import { T } from "./Text";

const Title = ({ children, sub }: { children: ReactNode; sub?: string }) => (
  <View style={{ marginTop: 2, marginBottom: 14 }}>
    <T v="title" lines={2}>
      {children}
    </T>
    {sub ? (
      <T v="small" c="ink2" lines={2} style={{ marginTop: 3 }}>
        {sub}
      </T>
    ) : null}
  </View>
);
const Chips = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{children}</View>;

export const openMove = (ids: string[]) => openSheet(<MoveSheet ids={ids} />);
export const openMenu = (id: string) => openSheet(<MenuSheet id={id} />);

/** Everything a list needs to draw its rows. */
export function useRows(hideProject?: boolean): (e: Entry, day?: string) => ItemRowProps {
  const zone = useZone();
  const today = useDay();
  const index = useIndex();
  const actions = useActions();
  const { hues } = useColors();
  return useCallback(
    (e, day = today) => {
      const project = index.projectOf(e.id);
      return { e, day, zone, actions, project, hue: project && hues[index.hueOf(project.id)], photo: index.photosOf(e.id).length > 0, hideProject, onMove: openMove, onMenu: openMenu };
    },
    [zone, today, index, actions, hues, hideProject],
  );
}

function MoveSheet({ ids }: { ids: string[] }) {
  const actions = useActions();
  const today = useDay();
  const zone = useZone();
  const first = useData((s) => s.entries.get(ids[0]));
  const current = ids.length === 1 && first ? dayOf(first, zone) : undefined;
  const go = (day: string | null) => {
    closeSheet();
    actions.move(ids, day);
  };
  const quick = [0, 1, 2, 3].map((n) => addDays(today, n));
  // The start of the coming week.
  const sunday = addDays(today, 7 - weekdayIndex(today));
  if (!quick.includes(sunday)) quick.push(sunday);
  return (
    <View>
      <Title sub={ids.length === 1 ? first?.title : undefined}>{ids.length === 1 ? "Move to" : `Move ${ids.length} items to`}</Title>
      <Chips>
        {quick.map((day) => (
          <Chip key={day} testID={`quick-${day}`} label={dayName(day, today)} on={day === current} onPress={() => go(day)} />
        ))}
        {first?.kind === "event" ? null : <Chip label="No date" icon="close" onPress={() => go(null)} />}
      </Chips>
      <View style={{ height: 22 }} />
      <MonthGrid value={current} today={today} onPick={go} />
    </View>
  );
}

function MenuSheet({ id }: { id: string }) {
  const e = useData((s) => s.entries.get(id));
  const actions = useActions();
  const { edits } = useCore();
  const index = useIndex();
  if (!e) return null;
  const closed = isClosed(e);
  const then = (run: () => void) => () => {
    closeSheet();
    run();
  };
  const project = index.projectOf(id);
  return (
    <View>
      <Title sub={project?.title}>{e.title}</Title>
      {isActionable(e) && e.kind !== "event" ? <MenuRow icon={closed ? "undo" : "check"} label={closed ? "Open it again" : "Finish"} onPress={then(() => actions.toggle(e))} right={null} /> : null}
      {closed ? null : <MenuRow icon="move" label="Move to…" onPress={() => openMove([id])} />}
      {closed ? null : <MenuRow icon="bell" label="Remind me…" onPress={() => openReminder(e, (remind_at) => edits.set(id, { remind_at }))} />}
      {e.kind === "task" && !closed ? <MenuRow icon="focus" label="Focus on it" onPress={then(() => router.push({ pathname: "/focus/[id]", params: { id } }))} right={null} /> : null}
      <MenuRow icon="folder" label="Project…" value={project?.title} onPress={() => openProject(project?.id, (to) => edits.assign(id, to))} />
      <Rule />
      {isActionable(e) && !closed ? <MenuRow icon="close" label="No longer happening" onPress={then(() => actions.drop([id]))} right={null} /> : null}
      <MenuRow icon="trash" label="Delete" danger onPress={then(() => actions.remove([id]))} />
    </View>
  );
}

// ---- Dates and times --------------------------------------------------------------------------------------------

const two = (n: number) => String(n).padStart(2, "0");

/** The phone's own clock dialog. */
export function pickTime(time: string | undefined, onPick: (time: string) => void): void {
  const [h, m] = (time ?? "09:00").split(":").map(Number);
  const value = new Date(2026, 0, 1, h, m);
  DateTimePickerAndroid.open({ value, mode: "time", is24Hour: clock("13:00") === "13:00", onValueChange: (_e, d) => onPick(`${two(d.getHours())}:${two(d.getMinutes())}`) });
}

const TIMES = ["09:00", "12:00", "15:00", "18:00", "21:00"];

type WhenProps = {
  title: string;
  value?: string;
  /** Offers "no time", which means by the end of the day. */
  timeOptional?: boolean;
  quick?: Array<{ label: string; iso: string }>;
  onSet(iso: string | null): void;
};
export const openWhen = (p: WhenProps) => openSheet(<WhenSheet {...p} />);

function WhenSheet({ title, value, timeOptional, quick, onSet }: WhenProps) {
  const zone = useZone();
  const today = useDay();
  const now = useNow();
  const known = value ? zone.toLocal(value) : undefined;
  const [slot] = useState(() => nextSlot(TIMES, now, zone));
  const [day, setDay] = useState(known && known.date >= today ? known.date : timeOptional ? today : slot.day);
  const [time, setTime] = useState<string | undefined>(known ? (known.time === "23:59" ? undefined : known.time) : timeOptional ? undefined : slot.time);
  const iso = zone.toIso(day, time ?? "23:59");
  const past = Date.parse(iso) <= now.getTime();
  const set = (next: string | null) => {
    closeSheet();
    haptic();
    onSet(next);
  };
  return (
    <View>
      <Title>{title}</Title>
      {quick?.length ? (
        <View style={{ marginBottom: 20 }}>
          <Chips>
            {quick.map((q) => (
              <Chip key={q.label} label={q.label} onPress={() => set(q.iso)} />
            ))}
          </Chips>
        </View>
      ) : null}
      <MonthGrid value={day} today={today} onPick={setDay} />
      <View style={{ height: 14 }} />
      <Chips>
        {timeOptional ? <Chip label="No time" on={!time} onPress={() => setTime(undefined)} /> : null}
        {TIMES.map((t) => (
          <Chip key={t} label={clock(t)} on={t === time} onPress={() => setTime(t)} />
        ))}
        <Chip icon="clock" label={time && !TIMES.includes(time) ? clock(time) : "Other"} on={!!time && !TIMES.includes(time)} onPress={() => pickTime(time, setTime)} />
      </Chips>
      <View style={{ flexDirection: "row", gap: 10, marginTop: 24 }}>
        {value ? <Button label="Remove" onPress={() => set(null)} /> : null}
        <Button fill kind="primary" disabled={past} label={past ? "That has passed" : `Set ${whenLabel(iso, today, zone).replace(/^T(oday|omorrow)/, "t$1")}`} onPress={() => set(iso)} testID="when-set" />
      </View>
    </View>
  );
}

export function openReminder(e: Entry, onSet: (iso: string | null) => void): void {
  openSheet(<ReminderSheet e={e} onSet={onSet} />);
}
function ReminderSheet({ e, onSet }: { e: Entry; onSet(iso: string | null): void }) {
  const zone = useZone();
  const now = useNow();
  const today = useDay();
  const nowMs = now.getTime();
  const due = e.due_at && zone.toLocal(e.due_at).time !== "23:59" ? Date.parse(e.due_at) : undefined;
  const isoOf = (ms: number) => {
    const l = zone.toLocal(ms);
    return zone.toIso(l.date, l.time);
  };
  const quick = [
    { label: "In an hour", iso: isoOf(nowMs + 3_600_000) },
    { label: "This evening", iso: zone.toIso(today, "18:00") },
    { label: "Tomorrow morning", iso: zone.toIso(addDays(today, 1), "09:00") },
    ...(due ? [{ label: "30 min before", iso: isoOf(due - 1_800_000) }, { label: "A day before", iso: isoOf(due - 86_400_000) }] : []),
  ].filter((q) => Date.parse(q.iso) > nowMs);
  return <WhenSheet title="Remind me" value={e.remind_at} quick={quick} onSet={onSet} />;
}

// ---- Project, repeat --------------------------------------------------------------------------------------------

export const openProject = (value: string | undefined, onPick: (id: string | null) => void) => openSheet(<ProjectSheet value={value} onPick={onPick} />);

function ProjectSheet({ value, onPick }: { value?: string; onPick(id: string | null): void }) {
  const index = useIndex();
  const { edits } = useCore();
  const { hues, field } = useColors();
  const [name, setName] = useState("");
  const pick = (id: string | null) => {
    closeSheet();
    haptic();
    onPick(id);
  };
  return (
    <View>
      <Title>Project</Title>
      {index.projects
        .filter((p) => !isClosed(p) || p.id === value)
        .map((p) => (
          <Press key={p.id} sink={0.99} onPress={() => pick(p.id)} accessibilityLabel={p.title} style={{ flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52 }}>
            <Dot color={hues[index.hueOf(p.id)]} size={13} />
            <T v="item" lines={1} style={{ flex: 1 }}>
              {p.title}
            </T>
            {p.id === value ? <Icon name="check" /> : null}
          </Press>
        ))}
      {value ? <MenuRow label="No project" onPress={() => pick(null)} right={null} /> : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10, backgroundColor: field, borderRadius: 14, paddingLeft: 14, paddingRight: 6, height: 50 }}>
        <Field v="item" value={name} onChangeText={setName} placeholder="New project" maxLength={80} style={{ flex: 1 }} onSubmitEditing={() => name.trim() && pick(edits.project(name))} returnKeyType="done" />
        {name.trim() ? <Button small kind="primary" label="Add" onPress={() => pick(edits.project(name))} /> : null}
      </View>
    </View>
  );
}

const PRIORITIES: Array<{ value: Priority | null; label: string; sub: string }> = [
  { value: "urgent", label: "Urgent", sub: "Rings like an alarm and always comes first" },
  { value: "high", label: "High", sub: "Comes before everything normal" },
  { value: null, label: "Normal", sub: "In the order of the day" },
  { value: "low", label: "Low", sub: "When there is time" },
];
export const openPriority = (value: Priority | undefined, onPick: (p: Priority | null) => void) =>
  openSheet(
    <View>
      <Title>Priority</Title>
      {PRIORITIES.map((p) => (
        <MenuRow
          key={p.label}
          label={p.label}
          sub={p.sub}
          right={(value ?? null) === p.value || (value === "normal" && p.value === null) ? <Icon name="check" /> : <View />}
          onPress={() => {
            closeSheet();
            haptic();
            onPick(p.value);
          }}
        />
      ))}
    </View>,
  );

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export const openRepeat = (e: Entry, onPick: (rule: string | null) => void) => openSheet(<RepeatSheet e={e} onPick={onPick} />);

function RepeatSheet({ e, onPick }: { e: Entry; onPick(rule: string | null): void }) {
  const zone = useZone();
  const today = useDay();
  const start = dayOf(e, zone) ?? today;
  const current = typeof e.attrs?.repeat === "string" ? e.attrs.repeat : undefined;
  const rule = parseRepeat(current);
  const [days, setDays] = useState<number[]>(rule?.every === "week" ? (rule.days ?? [weekdayIndex(start)]) : []);
  const pick = (r: string | null) => {
    closeSheet();
    haptic();
    onPick(r);
  };
  const options = ["daily", "weekdays", canonicalRepeat("weekly", start)!, canonicalRepeat("monthly", start)!, canonicalRepeat("yearly", start)!];
  const own = days.length ? canonicalRepeat(`weekly:${days.map((d) => DAYS[d]).join(",")}`, start)! : undefined;
  return (
    <View>
      <Title>Repeat</Title>
      <Chips>
        <Chip label="Never" on={!current} onPress={() => pick(null)} />
        {options.map((r) => (
          <Chip key={r} label={repeatLabel(r)!} on={r === current} onPress={() => pick(r)} />
        ))}
      </Chips>
      <T v="label" c="ink2" style={{ marginTop: 22, marginBottom: 10 }}>
        Or on these days
      </T>
      <View style={{ flexDirection: "row", gap: 6 }}>
        {DAYS.map((d, i) => (
          <Chip key={d} label={d[0].toUpperCase()} on={days.includes(i)} onPress={() => setDays((xs) => (xs.includes(i) ? xs.filter((x) => x !== i) : [...xs, i]))} />
        ))}
      </View>
      {own && own !== current ? <Button kind="primary" label={repeatLabel(own)!} onPress={() => pick(own)} style={{ marginTop: 20 }} /> : null}
    </View>
  );
}

// ---- Adding by hand ---------------------------------------------------------------------------------------------

export const openNewItem = (preset: { day?: string; project?: string; kind?: NewKind } = {}) => openSheet(<NewItemSheet {...preset} />);

type NewKind = "task" | "event" | "idea" | "note";
const NEW_KINDS = [
  { value: "task", label: "Task" },
  { value: "event", label: "Event" },
  { value: "idea", label: "Idea" },
  { value: "note", label: "Note" },
] as const;

/** Adding something without the assistant. Works offline like everything else. */
function NewItemSheet({ day: presetDay, project: presetProject, kind: presetKind }: { day?: string; project?: string; kind?: NewKind }) {
  const { edits } = useCore();
  const index = useIndex();
  const zone = useZone();
  const today = useDay();
  const { hues, line } = useColors();
  const [kind, setKind] = useState<NewKind>(presetKind ?? "task");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [day, setDay] = useState<string | undefined>(presetDay ?? today);
  const [time, setTime] = useState<string>();
  const [project, setProject] = useState(presetProject);
  const dated = kind === "task" || kind === "event";
  const owner = index.projects.find((p) => p.id === project);

  const add = () => {
    const at = dated && day && (time || kind === "event") ? zone.toIso(day, time ?? "09:00") : undefined;
    const id = edits.add({ kind, title, note, project, ...(dated && day && !at ? { day } : {}), ...(at ? { due: at } : {}) });
    if (!id) return;
    haptic("done");
    closeSheet();
    showToast("Added", { label: "Open", run: () => router.push({ pathname: "/item/[id]", params: { id } }) });
  };
  const nextDay = () => {
    const options = [today, addDays(today, 1), addDays(today, 2), undefined];
    return options[(options.indexOf(day) + 1) % options.length];
  };
  return (
    <View>
      <Segments<NewKind> options={NEW_KINDS} value={kind} onChange={setKind} />
      <Field testID="new-title" v="title" autoFocus value={title} onChangeText={setTitle} placeholder={{ task: "What needs doing?", event: "What's happening?", idea: "What's the idea?", note: "Title" }[kind]} maxLength={300} multiline submitBehavior="submit" onSubmitEditing={add} style={{ marginTop: 20, minHeight: 34 }} />
      {dated ? null : <Field value={note} onChangeText={setNote} placeholder="More about it" multiline maxLength={10_000} style={{ marginTop: 10, minHeight: 60, textAlignVertical: "top" }} />}
      <View style={{ height: 1, backgroundColor: line, marginVertical: 16 }} />
      <Chips>
        {dated ? <Chip icon="calendar" label={day ? dayName(day, today) : "No date"} onPress={() => setDay(nextDay())} /> : null}
        {dated && day ? <Chip icon="clock" label={time ? clock(time) : kind === "event" ? "9 am" : "Time"} on={!!time} onPress={() => pickTime(time, setTime)} onClear={time ? () => setTime(undefined) : undefined} /> : null}
        {index.projects
          .filter((p) => !isClosed(p))
          .slice(0, 8)
          .map((p) => (
            <Chip key={p.id} label={p.title} dot={hues[index.hueOf(p.id)]} on={p.id === owner?.id} onPress={() => setProject(p.id === project ? undefined : p.id)} />
          ))}
      </Chips>
      <Button testID="new-add" kind="primary" label="Add" disabled={!title.trim()} onPress={add} style={{ marginTop: 22 }} />
    </View>
  );
}

/** Fields that hold a day and a time, in the words the app uses. */
export function useWhenText(e: Entry): { planned?: string; due?: string; remind?: string } {
  const zone = useZone();
  const today = useDay();
  return {
    planned: e.scheduled_for && dayName(e.scheduled_for, today),
    due: e.due_at && whenLabel(e.due_at, today, zone),
    remind: e.remind_at && whenLabel(e.remind_at, today, zone),
  };
}
