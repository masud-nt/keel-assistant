import { useMemo, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import type { Entry } from "@pa/shared";
import { useCore, useData, useIndex } from "../core/context";
import { useColors } from "../theme/theme";
import { Empty, Field, Group, MenuRow } from "../ui/bits";
import { Button, IconButton } from "../ui/Button";
import { closeSheet, openSheet, showToast } from "../ui/overlay";
import { Page } from "../ui/Page";
import { T } from "../ui/Text";

/** What the assistant keeps in mind about someone. All of it can be corrected or taken back. */
export default function KnowsScreen() {
  const entries = useData((s) => s.entries);
  const index = useIndex();
  const { ways, people } = useMemo(() => {
    const live = [...entries.values()].filter((e) => !e.deleted_at);
    return { ways: live.filter((e) => e.kind === "preference").sort((a, b) => (a.created_at < b.created_at ? 1 : -1)), people: live.filter((e) => e.kind === "person").sort((a, b) => a.title.localeCompare(b.title)) };
  }, [entries]);
  return (
    <Page title="What Keel knows" right={<IconButton icon="plus" label="Add something" onPress={() => openWay()} testID="add-way" />}>
      <T c="ink2" style={{ marginHorizontal: 4, marginTop: 2 }}>
        Keel keeps these in mind when you talk to it.
      </T>
      {ways.length ? (
        <Group title="Your ways">
          {ways.map((e) => (
            <MenuRow key={e.id} label={e.title} sub={e.body} onPress={() => openWay(e)} />
          ))}
        </Group>
      ) : (
        <Empty icon="sparkle" title="Nothing yet" text="Tell Keel something like “I don't take calls on Fridays” or “keep answers short”, and it lands here." action="Add something" onAction={() => openWay()} />
      )}
      {people.length ? (
        <Group title="People you mention">
          {people.map((e) => (
            <MenuRow key={e.id} label={e.title} value={index.projectOf(e.id)?.title} onPress={() => router.push({ pathname: "/item/[id]", params: { id: e.id } })} />
          ))}
        </Group>
      ) : null}
    </Page>
  );
}

const openWay = (e?: Entry) => openSheet(<WaySheet e={e} />);

function WaySheet({ e }: { e?: Entry }) {
  const c = useColors();
  const { edits } = useCore();
  // A model may have put the details in the body. Here they are one text.
  const before = e ? [e.title, e.body].filter(Boolean).join("\n") : "";
  const [text, setText] = useState(before);
  const save = () => {
    closeSheet();
    const [title, ...rest] = text.trim().split("\n");
    if (e) edits.set(e.id, { title, body: rest.join("\n").trim() });
    else edits.add({ kind: "preference", title, note: rest.join("\n") });
  };
  const forget = () => {
    closeSheet();
    const { undo } = edits.remove([e!.id]);
    showToast("Forgotten", { label: "Undo", run: undo });
  };
  return (
    <View>
      <T v="title">{e ? "One of your ways" : "What should Keel keep in mind?"}</T>
      <View style={{ backgroundColor: c.field, borderRadius: 16, padding: 16, marginVertical: 18 }}>
        <Field testID="way" autoFocus={!e} multiline value={text} onChangeText={setText} placeholder="I don't take calls on Fridays" maxLength={400} style={{ minHeight: 72, textAlignVertical: "top" }} />
      </View>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {e ? <Button kind="danger" label="Forget it" onPress={forget} testID="forget" /> : null}
        <Button fill kind="primary" label="Save" disabled={!text.trim() || text.trim() === before} onPress={save} testID="submit" />
      </View>
    </View>
  );
}
