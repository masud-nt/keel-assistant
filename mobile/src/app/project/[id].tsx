import { useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { bucketise, doneAt, isActionable, isClosed, type Entry } from "@pa/shared";
import { BlockView } from "../../assistant/Blocks";
import { useActions } from "../../core/actions";
import { useCore, useData, useDay, useIndex, useZone } from "../../core/context";
import { HUES } from "../../data/derive";
import { Note } from "../../item/parts";
import { catchUp, forgetCatchup, useCatchup } from "../../project/catchup";
import { EDGE, useColors } from "../../theme/theme";
import { EditText, Empty, MenuRow, Rich, Rule, Section, Working } from "../../ui/bits";
import { Button, Card, Dot, IconButton } from "../../ui/Button";
import { TalkBar } from "../../ui/Dock";
import { haptic } from "../../ui/haptics";
import { Icon } from "../../ui/Icon";
import { ItemRow } from "../../ui/ItemRow";
import { closeSheet, openSheet } from "../../ui/overlay";
import { goBack, Page } from "../../ui/Page";
import { Photo } from "../../ui/Photo";
import { Press } from "../../ui/Press";
import { openProject, useRows } from "../../ui/sheets";
import { T } from "../../ui/Text";

const DONE_SHOWN = 20;

export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = useData((s) => s.entries.get(id));
  if (!p || p.deleted_at || p.kind !== "project") {
    return (
      <Page>
        <Empty icon="folder" title="Not here any more" text="This project was deleted. Its items are still in your lists." action="Go back" onAction={goBack} />
      </Page>
    );
  }
  return <Project key={p.id} p={p} />;
}

function Project({ p }: { p: Entry }) {
  const { edits } = useCore();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const zone = useZone();
  const today = useDay();
  const index = useIndex();
  const row = useRows(true);
  const members = index.membersOf(p.id);
  const hue = c.hues[index.hueOf(p.id)];
  const [showDone, setShowDone] = useState(false);
  const parent = index.projectOf(p.id);
  const pickParent = () => openProject(parent?.id, (to) => edits.act([{ do: "edit", id: p.id, project: to && index.projects.find((x) => x.id === to)!.title }]));

  const lists = useMemo(() => {
    const b = bucketise(members, today, zone);
    const kinds = (...k: string[]) => members.filter((e) => k.includes(e.kind));
    const known = new Set(["decision", "person", "image", "preference", "project"]);
    return {
      ...b,
      next: [...b.today, ...b.upcoming],
      decisions: kinds("decision").sort((x, y) => (x.created_at < y.created_at ? 1 : -1)),
      people: kinds("person"),
      notes: members.filter((e) => !isActionable(e) && !known.has(e.kind)),
      photos: [...kinds("image"), ...members.flatMap((e) => index.photosOf(e.id))],
      finished: members.filter((e) => isActionable(e) && e.status === "done").sort((x, y) => (doneAt(x) < doneAt(y) ? 1 : -1)),
    };
  }, [members, today, zone, index]);
  const open = lists.overdue.length + lists.next.length + lists.waiting.length + lists.someday.length;
  const summary = [open ? `${open} open` : "Nothing open", lists.overdue.length && `${lists.overdue.length} late`, lists.finished.length && `${lists.finished.length} finished`].filter(Boolean).join(", ");

  const section = (title: string, items: Entry[], late = false) =>
    items.length ? (
      <View key={title}>
        <Section title={title} count={items.length} late={late} />
        {items.map((e) => (
          <ItemRow key={e.id} {...row(e)} role={(e.attrs?.roles as Record<string, string> | undefined)?.[p.id]} />
        ))}
      </View>
    ) : null;

  return (
    <Page
      right={<IconButton icon="more" label="More" onPress={() => openProjectMenu(p.id)} testID="project-menu" />}
      footer={
        <View style={{ paddingBottom: insets.bottom + 2 }}>
          <TalkBar about={{ id: p.id, title: p.title, project: true }} />
        </View>
      }
      bottom={0}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", marginTop: 6, gap: 14 }}>
        <View style={{ width: 20, height: 30, justifyContent: "center" }}>
          <Dot color={hue} size={20} />
        </View>
        <View style={{ flex: 1 }}>
          <EditText v="title" value={p.title} required multiline submitBehavior="blurAndSubmit" maxLength={120} accessibilityLabel="Project name" onSave={(title) => edits.set(p.id, { title })} />
          <T v="label" c="ink2" num style={{ marginTop: 4 }}>
            {isClosed(p) ? `Archived. ${summary}` : summary}.
          </T>
          <Press testID="parent" hitSlop={8} accessibilityLabel={parent ? `Part of ${parent.title}` : "Part of another project"} onPress={() => (parent ? router.push({ pathname: "/project/[id]", params: { id: parent.id } }) : pickParent())} onLongPress={pickParent} style={{ marginTop: 4 }}>
            <T v="label" c="ink3">
              {parent ? `Part of ${parent.title}` : "Part of a company?"}
            </T>
          </Press>
        </View>
      </View>

      {members.length > 2 ? <CatchupCard p={p} /> : null}
      {members.length ? null : <Empty icon="folder" title="Nothing here yet" text={`Tell Keel something about ${p.title}, or add an item with the plus below.`} />}

      {section("Late", lists.overdue, true)}
      {section("Next", lists.next)}
      {section("Waiting on others", lists.waiting)}
      {section("No date", lists.someday)}
      {section("Decisions", lists.decisions)}
      {section("Notes and ideas", lists.notes)}
      {section("People", lists.people)}
      {section("Belongs to it", members.filter((e) => e.kind === "project"))}
      {lists.photos.length ? (
        <>
          <Section title="Photos" count={lists.photos.length} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -EDGE }} contentContainerStyle={{ paddingHorizontal: EDGE, gap: 10 }}>
            {lists.photos.map((e) => (
              <Photo key={e.id} e={e} size={118} />
            ))}
          </ScrollView>
        </>
      ) : null}
      {members.length ? <Note e={p} title="About" placeholder="What this is, who it's for, where it's going" /> : null}
      {lists.finished.length ? (
        <>
          <Section title="Finished" count={lists.finished.length} action={showDone ? "Hide" : "Show"} onAction={() => setShowDone(!showDone)} />
          {showDone ? lists.finished.slice(0, DONE_SHOWN).map((e) => <ItemRow key={e.id} {...row(e, "9999-12-31")} />) : null}
        </>
      ) : null}
      <View style={{ height: 24 }} />
    </Page>
  );
}

/** Where it stands, in a few sentences. Asked for, never shown by itself. */
function CatchupCard({ p }: { p: Entry }) {
  const { assistant } = useCore();
  const catchup = useCatchup(p.id);
  const ask = () => void catchUp(assistant, p.id);
  if (!catchup) return <Button icon="sparkle" label="Catch me up" onPress={ask} testID="catch-up" style={{ marginTop: 18 }} />;
  return (
    <Card style={{ marginTop: 18 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 9, marginTop: -8, marginRight: -10, marginBottom: 2 }}>
        <Icon name="sparkle" size={17} c="ink2" />
        <T v="label" c="ink2" style={{ flex: 1 }}>
          Where it stands
        </T>
        {catchup.writing ? null : <IconButton icon="retry" size={18} label="Write it again" onPress={ask} />}
        <IconButton icon="close" size={19} label="Close" onPress={() => forgetCatchup(p.id)} />
      </View>
      {catchup.text ? <Rich text={catchup.text} /> : catchup.problem ? <T c="ink2">{catchup.problem}</T> : <Working />}
      {catchup.blocks.map((b, i) => (
        <View key={i} style={{ marginTop: 14 }}>
          <BlockView block={b} />
        </View>
      ))}
    </Card>
  );
}

const openProjectMenu = (id: string) => openSheet(<ProjectMenu id={id} />);

function ProjectMenu({ id }: { id: string }) {
  const p = useData((s) => s.entries.get(id));
  const { edits } = useCore();
  const actions = useActions();
  const index = useIndex();
  const c = useColors();
  if (!p) return null;
  const current = index.hueOf(id);
  const closed = isClosed(p);
  const then = (run: () => void) => () => {
    closeSheet();
    run();
  };
  return (
    <View>
      <T v="title" lines={2} style={{ marginTop: 2, marginBottom: 16 }}>
        {p.title}
      </T>
      <T v="label" c="ink2" style={{ marginBottom: 10 }}>
        Colour
      </T>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 14 }}>
        {Array.from({ length: HUES }, (_, i) => (
          <Press
            key={i}
            accessibilityLabel={`Colour ${i + 1}`}
            accessibilityState={{ selected: i === current }}
            hitSlop={4}
            onPress={() => {
              haptic();
              edits.set(id, { attrs: { hue: i } });
            }}
            style={{ width: 36, height: 36, borderRadius: 13, backgroundColor: c.hues[i], alignItems: "center", justifyContent: "center" }}
          >
            {i === current ? <Icon name="check" size={18} color={c.surface} weight={3} /> : null}
          </Press>
        ))}
      </View>
      <Rule />
      <MenuRow icon={closed ? "undo" : "archive"} label={closed ? "Bring it back" : "Archive"} sub={closed ? undefined : "Hides the project. Its items stay where they are."} onPress={then(() => edits.set(id, { status: closed ? null : "done" }))} right={null} />
      <MenuRow
        icon="trash"
        label="Delete"
        danger
        onPress={then(() => {
          goBack();
          actions.remove([id], "Project deleted. Its items stay");
        })}
      />
    </View>
  );
}
