import { useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { isClosed } from "@pa/shared";
import { useCore, useData, useDay, useIndex, useZone } from "../../core/context";
import { projectCards, type ProjectCard } from "../../data/derive";
import { dueLabel } from "../../data/format";
import { EDGE, radius, useColors } from "../../theme/theme";
import { Empty, Field, Section } from "../../ui/bits";
import { Button, Dot, IconButton } from "../../ui/Button";
import { DOCK_SPACE, openAssistant } from "../../ui/Dock";
import { closeSheet, openSheet } from "../../ui/overlay";
import { Press } from "../../ui/Press";
import { T } from "../../ui/Text";

export default function ProjectsScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const zone = useZone();
  const today = useDay();
  const entries = useData((s) => s.entries);
  const index = useIndex();
  const cards = useMemo(() => projectCards(entries, index, today, zone), [entries, index, today, zone]);
  const live = cards.filter((x) => !isClosed(x.project));
  const archived = cards.filter((x) => isClosed(x.project));
  const open = live.reduce((n, x) => n + x.open, 0);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.paper }} contentContainerStyle={{ paddingTop: insets.top + 10, paddingHorizontal: EDGE, paddingBottom: insets.bottom + DOCK_SPACE }} showsVerticalScrollIndicator={false}>
      <View style={{ flexDirection: "row" }}>
        <View style={{ flex: 1 }}>
          <T v="display">Projects</T>
          {live.length ? (
            <T v="label" c="ink2" num style={{ marginTop: 1 }}>
              {live.length} running, {open} open {open === 1 ? "item" : "items"}
            </T>
          ) : null}
        </View>
        <View style={{ marginRight: -10 }}>
          <IconButton icon="plus" label="New project" onPress={() => openSheet(<NewProject />)} testID="new-project" />
        </View>
      </View>
      <View style={{ gap: 10, marginTop: 18 }}>
        {live.map((x) => (
          <ProjectTile key={x.project.id} x={x} />
        ))}
      </View>
      {live.length ? null : <Empty icon="layers" title="No projects yet" text="Mention a company or a client when you tell Keel something, and it gets its own page here." action="Tell Keel" onAction={() => openAssistant({ compose: "1" })} />}
      {archived.length ? (
        <>
          <Section title="Archived" count={archived.length} />
          {archived.map((x) => (
            <Press key={x.project.id} onPress={() => router.push({ pathname: "/project/[id]", params: { id: x.project.id } })} style={{ minHeight: 48, justifyContent: "center" }}>
              <T v="item" c="ink3">
                {x.project.title}
              </T>
            </Press>
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}

function ProjectTile({ x }: { x: ProjectCard }) {
  const c = useColors();
  const zone = useZone();
  const today = useDay();
  const index = useIndex();
  const hue = c.hues[index.hueOf(x.project.id)];
  const due = x.next && dueLabel(x.next, today, zone);
  const quiet = x.open > 0 && x.quietDays >= 7;
  const most = Math.max(1, ...x.activity);
  return (
    <Press
      testID={`project-${x.project.id}`}
      sink={0.985}
      accessibilityLabel={`${x.project.title}, ${x.open} open${x.late ? `, ${x.late} late` : ""}`}
      onPress={() => router.push({ pathname: "/project/[id]", params: { id: x.project.id } })}
      style={{ backgroundColor: c.surface, borderRadius: radius.card, padding: 17, paddingBottom: 15 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
        <Dot color={hue} size={12} />
        <T v="heading" lines={1} style={{ flex: 1 }}>
          {x.project.title}
        </T>
        {x.late ? (
          <T v="label" c="urgent" num>
            {x.late} late
          </T>
        ) : quiet ? (
          <T v="label" c="ink3" num>
            Quiet for {x.quietDays} days
          </T>
        ) : null}
      </View>
      <View style={{ flexDirection: "row", alignItems: "flex-end", marginTop: 9, gap: 16 }}>
        <View style={{ flex: 1 }}>
          <T v="item" lines={2} c={x.next ? "ink" : "ink3"} style={{ fontWeight: "400" }}>
            {x.next?.title ?? "Nothing open"}
          </T>
          <T v="small" c="ink3" num style={{ marginTop: 3 }}>
            {[index.projectOf(x.project.id)?.title, x.next && (due?.text ?? (x.next.scheduled_for === today ? "today" : undefined)), `${x.open} open`].filter(Boolean).join(" · ")}
          </T>
        </View>
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 2, height: 26 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {x.activity.map((n, i) => (
            <View key={i} style={{ width: 3.5, height: n ? 5 + (n / most) * 21 : 3, borderRadius: 2, backgroundColor: n ? hue : c.line }} />
          ))}
        </View>
      </View>
    </Press>
  );
}

function NewProject() {
  const { edits } = useCore();
  const [name, setName] = useState("");
  const add = () => {
    if (!name.trim()) return;
    const id = edits.project(name);
    closeSheet();
    router.push({ pathname: "/project/[id]", params: { id } });
  };
  return (
    <View>
      <T v="label" c="ink2">
        New project
      </T>
      <Field v="title" autoFocus value={name} onChangeText={setName} placeholder="Name" maxLength={80} onSubmitEditing={add} returnKeyType="done" style={{ marginTop: 12, minHeight: 36 }} testID="project-name" />
      <Button kind="primary" label="Create" disabled={!name.trim()} onPress={add} style={{ marginTop: 22 }} />
    </View>
  );
}
