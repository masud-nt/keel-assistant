import { View } from "react-native";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { isActionable, isClosed, trackerOf, type Entry } from "@pa/shared";
import { useActions } from "../../core/actions";
import { useCore, useData, useIndex } from "../../core/context";
import { kindName } from "../../data/format";
import { OwnFields, TypeFields } from "../../item/OwnFields";
import { ToolCard } from "../../tool/ToolView";
import { TrackCard } from "../../track/TrackCard";
import { Checklist } from "../../item/Checklist";
import { BigPhoto, Facts, Note, Origin, People, Photos, Related, Seats } from "../../item/parts";
import { EDGE, useColors } from "../../theme/theme";
import { EditText, Empty } from "../../ui/bits";
import { Button, Dot, IconButton } from "../../ui/Button";
import { openAssistant } from "../../ui/Dock";
import { Icon } from "../../ui/Icon";
import { kindIcon } from "../../ui/icons";
import { CheckCircle } from "../../ui/ItemRow";
import { goBack, Page } from "../../ui/Page";
import { Press } from "../../ui/Press";
import { openMenu, openMove, openProject } from "../../ui/sheets";
import { T } from "../../ui/Text";

export default function ItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const e = useData((s) => s.entries.get(id));
  if (!e || e.deleted_at) {
    return (
      <Page>
        <Empty icon="trash" title="Not here any more" text="This was deleted, on this phone or by the assistant." action="Go back" onAction={goBack} />
      </Page>
    );
  }
  if (e.kind === "project") return <Redirect href={{ pathname: "/project/[id]", params: { id } }} />;
  return <Item key={e.id} e={e} />;
}

const NOTE: Record<string, { title: string; placeholder: string }> = {
  image: { title: "Text in the photo", placeholder: "Nothing was read from it. Tap to add something." },
  person: { title: "What to remember", placeholder: "What they care about, how you met" },
  decision: { title: "Why", placeholder: "What spoke for it, and what against" },
};

function Item({ e }: { e: Entry }) {
  const { edits } = useCore();
  const actions = useActions();
  const closed = isClosed(e);
  const doable = isActionable(e) && e.kind !== "event";
  return (
    <Page
      right={
        <>
          <IconButton icon="reply" label="Ask Keel about this" onPress={() => openAssistant({ compose: "1", focus: e.id })} testID="item-ask" />
          <IconButton icon="more" label="More" onPress={() => openMenu(e.id)} testID="item-menu" />
        </>
      }
      footer={doable ? <Footer e={e} /> : undefined}
      bottom={doable ? 16 : 32}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", marginTop: 6 }}>
        {doable ? (
          <Press testID="item-check" onPress={() => actions.toggle(e)} sink={0.85} hitSlop={12} accessibilityRole="checkbox" accessibilityState={{ checked: closed }} accessibilityLabel={closed ? "Open it again" : "Finish"} style={{ width: 40, height: 34, justifyContent: "center" }}>
            <CheckCircle done={closed} size={27} tone={e.priority === "urgent" || e.priority === "high" ? e.priority : undefined} />
          </Press>
        ) : (
          <View style={{ width: 40, height: 34, justifyContent: "center" }}>
            <Icon name={kindIcon(e.kind)} size={24} c="ink3" />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <EditText testID="item-title" v="title" value={e.title} required multiline submitBehavior="blurAndSubmit" maxLength={500} accessibilityLabel="Title" onSave={(title) => edits.set(e.id, { title })} />
          {e.kind === "person" || e.kind === "type" ? <T v="label" c="ink3" style={{ marginTop: 6 }}>{e.attrs?.me ? "You" : kindName(e.kind)}</T> : <ProjectLine e={e} />}
        </View>
      </View>
      {e.kind === "image" ? <BigPhoto e={e} /> : null}
      {e.kind === "tool" ? <View style={{ marginTop: 18 }}><ToolCard e={e} page /></View> : null}
      {trackerOf(e) ? <View style={{ marginTop: 18 }}><TrackCard e={e} page /></View> : null}
      <Facts e={e} />
      {e.kind === "person" ? <Seats e={e} /> : null}
      {e.kind === "type" ? <TypeFields e={e} /> : e.kind === "image" || e.kind === "tool" ? null : <OwnFields e={e} />}
      <People e={e} />
      <Note e={e} {...NOTE[e.kind]} />
      {doable || e.kind === "idea" ? <Checklist e={e} /> : null}
      {e.kind === "image" ? null : <Photos e={e} />}
      <Related e={e} />
      {!isActionable(e) && !["person", "image", "type", "tool"].includes(e.kind) && !trackerOf(e) ? <Button icon="circle" label="Turn it into a task" onPress={() => edits.set(e.id, { kind: "task", status: "open" })} style={{ marginTop: 28, alignSelf: "flex-start" }} small /> : null}
      <Origin e={e} />
    </Page>
  );
}

function ProjectLine({ e }: { e: Entry }) {
  const { edits } = useCore();
  const c = useColors();
  const index = useIndex();
  const project = index.projectOf(e.id);
  const kind = isActionable(e) && e.kind !== "event" ? undefined : kindName(e.kind);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginTop: 6 }}>
      <Press
        testID="item-project"
        hitSlop={10}
        accessibilityLabel={project ? `Project: ${project.title}` : "Add to a project"}
        onPress={() => (project ? router.push({ pathname: "/project/[id]", params: { id: project.id } }) : openProject(undefined, (to) => edits.assign(e.id, to)))}
        onLongPress={() => openProject(project?.id, (to) => edits.assign(e.id, to))}
        style={{ flexDirection: "row", alignItems: "center", gap: 7 }}
      >
        {project ? <Dot color={c.hues[index.hueOf(project.id)]} /> : null}
        <T v="label" c={project ? "ink2" : "ink3"} lines={1}>
          {project ? project.title : "Add to a project"}
        </T>
      </Press>
      {kind ? (
        <T v="label" c="ink3">
          · {kind}
        </T>
      ) : null}
    </View>
  );
}

function Footer({ e }: { e: Entry }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const actions = useActions();
  const closed = isClosed(e);
  return (
    <View style={{ flexDirection: "row", gap: 10, paddingHorizontal: EDGE, paddingTop: 10, paddingBottom: insets.bottom + 12, backgroundColor: c.paper }}>
      {closed ? (
        <Button fill icon="undo" label="Open it again" onPress={() => actions.toggle(e)} testID="item-reopen" />
      ) : (
        <>
          <Button fill kind="primary" icon="check" label="Done" testID="item-done" onPress={() => { actions.toggle(e); goBack(); }} />
          <Button icon="focus" label="Focus" onPress={() => router.push({ pathname: "/focus/[id]", params: { id: e.id } })} testID="item-focus" />
          <Button icon="move" label="Move" onPress={() => openMove([e.id])} testID="item-move" />
        </>
      )}
    </View>
  );
}
