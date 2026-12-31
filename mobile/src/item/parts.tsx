import { useState } from "react";
import { Linking, ScrollView, useWindowDimensions, View } from "react-native";
import { router } from "expo-router";
import { findByName, isActionable, isClosed, type Entry, type EntrySet } from "@pa/shared";
import { photoProblem } from "../assistant/problems";
import { useCore, useData, useDay, useIndex, useZone } from "../core/context";
import { mentionsOf } from "../data/derive";
import { dayName, hoursAndMinutes, repeatLabel } from "../data/format";
import { pickFromCamera, pickFromLibrary, type Picked } from "../media/expoMedia";
import { keepPhoto } from "../media/photos";
import { EDGE, radius, useColors } from "../theme/theme";
import { EditText, MenuRow, Rich, Rule, Section, Working } from "../ui/bits";
import { Button, Chip, Dot, IconButton } from "../ui/Button";
import { Icon } from "../ui/Icon";
import type { IconName } from "../ui/icons";
import { ItemRow } from "../ui/ItemRow";
import { closeSheet, openSheet, showToast } from "../ui/overlay";
import { Photo } from "../ui/Photo";
import { Press } from "../ui/Press";
import { openMove, openPriority, openProject, openReminder, openRepeat, openWhen, useRows, useWhenText } from "../ui/sheets";
import { T } from "../ui/Text";
import { linksIn } from "../util/text";

const PRIORITY = { urgent: "Urgent", high: "High", normal: "Normal", low: "Low" } as const;

type Fact = { icon: IconName; label: string; value?: string; add: string; open(): void };

/** What is known about when and how: known facts as rows, the others as quiet offers underneath. */
export function Facts({ e }: { e: Entry }) {
  const { edits } = useCore();
  const when = useWhenText(e);
  const c = useColors();
  if (!isActionable(e)) return null;
  const event = e.kind === "event";
  const set = (s: EntrySet) => edits.set(e.id, s);
  const repeat = repeatLabel(e.attrs?.repeat);
  const waiting = e.status === "waiting";
  const people = peopleOf(e);
  const facts: Fact[] = [
    ...(event ? [] : [{ icon: "calendar" as const, label: "Do it", value: when.planned, add: "Day", open: () => openMove([e.id]) }]),
    { icon: event ? "calendar" : "flag", label: event ? "When" : "Due", value: when.due ?? (event ? when.planned : undefined), add: event ? "Day and time" : "Deadline", open: () => openWhen({ title: event ? "When" : "Due", value: e.due_at, timeOptional: !event, onSet: (due_at) => set({ due_at, ...(event ? { scheduled_for: null } : {}) }) }) },
    { icon: "bell", label: "Reminder", value: when.remind, add: "Reminder", open: () => openReminder(e, (remind_at) => set({ remind_at })) },
    { icon: "alarm", label: "Priority", value: e.priority && e.priority !== "normal" ? PRIORITY[e.priority] : undefined, add: "Priority", open: () => openPriority(e.priority, (priority) => set({ priority })) },
    { icon: "repeat", label: "Repeats", value: repeat, add: "Repeat", open: () => openRepeat(e, (rule) => set({ attrs: { repeat: rule } })) },
    ...(e.due_at && !event ? [{ icon: "lock" as const, label: "Deadline", value: e.attrs?.deadline === "fixed" ? "Fixed" : e.attrs?.deadline === "flexible" ? "Flexible" : undefined, add: "Fixed deadline", open: () => set({ attrs: { deadline: e.attrs?.deadline === "fixed" ? "flexible" : e.attrs?.deadline === "flexible" ? null : "fixed" } }) }] : []),
    ...(event ? [] : [{ icon: "repeat" as const, label: "Without an end", value: e.attrs?.ongoing === true ? "Ongoing" : undefined, add: "Ongoing", open: () => set({ attrs: { ongoing: e.attrs?.ongoing === true ? null : true } }) }]),
    { icon: "sunrise", label: "Morning brief", value: e.attrs?.brief === true ? "Every day" : undefined, add: "Every brief", open: () => set({ attrs: { brief: e.attrs?.brief === true ? null : true } }) },
    ...(event ? [] : [{ icon: "hourglass" as const, label: "Waiting", value: waiting ? (people[0] ? `On ${people[0]}` : "On someone") : undefined, add: "Waiting", open: () => set({ status: waiting ? "open" : "waiting" }) }]),
  ];
  const known = facts.filter((f) => f.value);
  const rest = isClosed(e) ? [] : facts.filter((f) => !f.value);
  return (
    <View style={{ marginTop: 18 }}>
      {known.length ? (
        <View style={{ backgroundColor: c.surface, borderRadius: radius.card, paddingHorizontal: 16, paddingVertical: 2 }}>
          {known.map((f, i) => (
            <View key={f.label}>
              {i ? <Rule inset={34} /> : null}
              <MenuRow icon={f.icon} label={f.label} value={f.value} onPress={f.open} />
            </View>
          ))}
        </View>
      ) : null}
      {rest.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -EDGE, marginTop: known.length ? 12 : 0 }} contentContainerStyle={{ paddingHorizontal: EDGE, gap: 8 }}>
          {rest.map((f) => (
            <Chip key={f.label} icon={f.icon} label={f.add} onPress={f.open} />
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const peopleOf = (e: Entry): string[] => (Array.isArray(e.attrs?.people) ? e.attrs.people.filter((p): p is string => typeof p === "string") : []);

/** The people an item is about. Each leads to everything about them. */
export function People({ e }: { e: Entry }) {
  const { edits } = useCore();
  const entries = useData((s) => s.entries);
  const people = peopleOf(e);
  if (!people.length || e.kind === "person") return null;
  const open = (name: string) => {
    const known = findByName(name, [...entries.values()].filter((x) => x.kind === "person" && !x.deleted_at));
    const id = known?.id ?? edits.add({ kind: "person", title: name });
    if (id) router.push({ pathname: "/item/[id]", params: { id } });
  };
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
      {people.map((name) => (
        <Chip key={name} icon="person" label={name} onPress={() => open(name)} />
      ))}
    </View>
  );
}

/** Where a person belongs, and what they do there. */
export function Seats({ e }: { e: Entry }) {
  const { edits } = useCore();
  const c = useColors();
  const index = useIndex();
  const roles = (e.attrs?.roles ?? {}) as Record<string, string>;
  const seats = index.projectsOf(e.id);
  return (
    <View style={{ marginTop: 18 }}>
      {seats.length ? (
        <View style={{ backgroundColor: c.surface, borderRadius: radius.card, paddingHorizontal: 16, paddingVertical: 2 }}>
          {seats.map((p, i) => (
            <View key={p.id}>
              {i ? <Rule inset={22} /> : null}
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 54 }}>
                <Dot color={c.hues[index.hueOf(p.id)]} size={10} />
                <View style={{ flex: 1, paddingVertical: 8 }}>
                  <T v="item" lines={1} onPress={() => router.push({ pathname: "/project/[id]", params: { id: p.id } })}>
                    {p.title}
                  </T>
                  <EditText v="small" value={roles[p.id] ?? ""} placeholder="Role" maxLength={60} accessibilityLabel={`Role at ${p.title}`} onSave={(role) => edits.set(e.id, { attrs: { roles: { ...roles, [p.id]: role } } })} />
                </View>
                <IconButton icon="close" size={17} label={`Take out of ${p.title}`} onPress={() => edits.unseat(e.id, p.id)} />
              </View>
            </View>
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: "row", marginTop: seats.length ? 12 : 0 }}>
        <Chip icon="plus" label={seats.length ? "Another project" : "Add to a project"} onPress={() => openProject(undefined, (to) => to && edits.seat(e.id, to))} />
      </View>
    </View>
  );
}

/** Reads like a page and turns into a text field when tapped. */
export function Note({ e, title = "Note", placeholder = "Add a note" }: { e: Entry; title?: string; placeholder?: string }) {
  const { edits } = useCore();
  const c = useColors();
  const [editing, setEditing] = useState(false);
  const body = e.body ?? "";
  const links = linksIn(`${e.title}\n${body}\n${typeof e.attrs?.url === "string" ? e.attrs.url : ""}`);
  return (
    <View>
      <Section title={title} action={editing ? "Done" : undefined} onAction={() => setEditing(false)} />
      {editing ? (
        <EditText testID="note-field" autoFocus multiline value={body} maxLength={20_000} placeholder={placeholder} onSave={(body) => edits.set(e.id, { body })} onDone={() => setEditing(false)} style={{ minHeight: 72, textAlignVertical: "top" }} />
      ) : (
        <Press testID="note" sink={1} accessibilityLabel={body ? `Note: ${body}` : placeholder} accessibilityHint="Tap to edit" onPress={() => setEditing(true)} style={{ minHeight: 32 }}>
          {body ? <Rich text={body} /> : <T c="ink3">{placeholder}</T>}
        </Press>
      )}
      {links.length ? (
        <View style={{ marginTop: 12, gap: 8 }}>
          {links.map((url) => (
            <Press key={url} accessibilityRole="link" accessibilityLabel={`Open ${url}`} onPress={() => void Linking.openURL(url).catch(() => showToast("No app can open that link"))} style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: c.surface, borderRadius: radius.control, paddingHorizontal: 14, height: 46 }}>
              <Icon name="link" size={17} c="ink2" />
              <T v="label" lines={1} style={{ flex: 1 }}>
                {url.replace(/^https?:\/\/(www\.)?/, "")}
              </T>
              <Icon name="chevronRight" size={16} c="faint" />
            </Press>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Photos on an item, and a way to add one. */
export function Photos({ e }: { e: Entry }) {
  const { attachPhoto } = useCore();
  const photos = useIndex().photosOf(e.id);
  const [busy, setBusy] = useState(0);
  const add = async (pick: () => Promise<Picked[] | null>) => {
    closeSheet();
    const picked = await pick().catch((e: unknown) => {
      console.warn("picker failed", e instanceof Error ? e.message : e);
      showToast("The photos couldn't be opened");
      return [];
    });
    if (!picked) return showToast("Keel isn't allowed to use the camera");
    setBusy((n) => n + picked.length);
    for (const p of picked) {
      try {
        await attachPhoto(e.id, await keepPhoto(p));
      } catch (e) {
        showToast(photoProblem(e));
      }
      setBusy((n) => n - 1);
    }
  };
  const choose = () =>
    openSheet(
      <View>
        <MenuRow icon="camera" label="Take a photo" onPress={() => void add(pickFromCamera)} right={null} />
        <MenuRow icon="image" label="Choose from your photos" onPress={() => void add(() => pickFromLibrary(4))} right={null} />
      </View>,
    );
  if (!photos.length && !busy) return <Button small icon="camera" label="Add a photo" onPress={choose} style={{ alignSelf: "flex-start", marginTop: 20 }} />;
  return (
    <View>
      <Section title="Photos" count={photos.length} action="Add" onAction={choose} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -EDGE }} contentContainerStyle={{ paddingHorizontal: EDGE, gap: 10 }}>
        {photos.map((p) => (
          <Photo key={p.id} e={p} size={132} />
        ))}
        {busy ? (
          <View style={{ width: 132, height: 132, alignItems: "center", justifyContent: "center" }}>
            <Working />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

/** A photo's own page: the picture, as large as fits. */
export function BigPhoto({ e }: { e: Entry }) {
  const { width } = useWindowDimensions();
  const file = e.attrs?.file as { width?: number; height?: number } | undefined;
  const ratio = file?.width && file.height ? file.height / file.width : 1;
  const w = width - EDGE * 2;
  return (
    <View style={{ marginTop: 14 }}>
      <Photo e={e} size={w} height={Math.min(w * 1.25, w * ratio)} round={radius.card} />
    </View>
  );
}

/** What it is tied to, and for people everything that names them. */
export function Related({ e }: { e: Entry }) {
  const index = useIndex();
  const row = useRows();
  const entries = useData((s) => s.entries);
  const tied = index.relatedTo(e.id).map((r) => r.entry);
  const named = e.kind === "person" ? mentionsOf(entries, e.title) : [];
  const seen = new Set<string>([e.id]);
  const list = [...tied, ...named].filter((x) => !seen.has(x.id) && !!seen.add(x.id));
  if (!list.length) return null;
  const open = list.filter((x) => isActionable(x) && !isClosed(x));
  const rest = list.filter((x) => !open.includes(x));
  return (
    <View>
      <Section title={e.kind === "person" ? `About ${e.title}` : "Related"} count={list.length} />
      {[...open, ...rest].map((x) => (
        <ItemRow key={x.id} {...row(x)} />
      ))}
    </View>
  );
}

/** Where an item came from: the words it was made of, and when. */
export function Origin({ e }: { e: Entry }) {
  const c = useColors();
  const zone = useZone();
  const today = useDay();
  const said = useData((s) => (e.source_message ? s.messages.get(e.source_message)?.content : undefined));
  const added = dayName(zone.toLocal(e.created_at).date, today);
  const focused = typeof e.attrs?.focus === "number" ? e.attrs.focus : 0;
  const low = (s: string) => (/^(Today|Yesterday)/.test(s) ? s.toLowerCase() : s);
  return (
    <View style={{ marginTop: 34 }}>
      {said ? (
        <View style={{ borderLeftWidth: 2, borderLeftColor: c.line, paddingLeft: 14, marginBottom: 12 }}>
          <T v="small" c="ink3">
            Your words
          </T>
          <T v="small" c="ink2" style={{ marginTop: 3, fontSize: 14, lineHeight: 20 }}>
            {said}
          </T>
        </View>
      ) : null}
      <T v="small" c="ink3" num>
        {[`Added ${low(added)}`, focused ? `${hoursAndMinutes(focused)} of focus` : undefined].filter(Boolean).join(" · ")}
      </T>
    </View>
  );
}
