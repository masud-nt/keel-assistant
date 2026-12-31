import { useState } from "react";
import { View } from "react-native";
import type { Entry } from "@pa/shared";
import { useCore, useData } from "../core/context";
import { EditText, MenuRow, Rule } from "../ui/bits";
import { Button, IconButton } from "../ui/Button";
import { openConfirm } from "../ui/confirm";
import { closeSheet, openSheet } from "../ui/overlay";
import { T } from "../ui/Text";
import { openThread, useCompose } from "./compose";
import { NEW_THREAD } from "./talk";

export const openThreads = () => openSheet(<ThreadSheet />);

/** All conversations. They share one memory, so it doesn't matter in which one something was said. */
function ThreadSheet() {
  const { edits, assistant } = useCore();
  const entries = useData((s) => s.entries);
  const messages = useData((s) => s.messages);
  const open = useCompose((s) => s.threadId);
  const [old, setOld] = useState(false);
  const last = new Map<string | undefined, string>();
  for (const m of messages.values()) if (!m.deleted_at && m.created_at > (last.get(m.thread) ?? "")) last.set(m.thread, m.created_at);
  const all = [...entries.values()].filter((e) => e.kind === "thread" && !e.deleted_at).sort((a, b) => ((last.get(a.id) ?? a.created_at) < (last.get(b.id) ?? b.created_at) ? 1 : -1));
  const put = all.filter((e) => e.attrs?.archived === true);
  const shown = old ? put : all.filter((e) => e.attrs?.archived !== true);
  const go = (id: string | undefined) => {
    openThread(id);
    closeSheet();
  };
  const remove = (e: Entry | undefined) =>
    openConfirm({
      title: e ? "Delete this conversation?" : "Clear this conversation?",
      text: "Its words are removed for good. Everything Keel saved from it stays.",
      yes: e ? "Delete" : "Clear",
      danger: true,
      onYes: () => {
        assistant.clear(e?.id);
        if (open === e?.id) openThread(undefined);
      },
    });
  return (
    <View>
      <T v="title" style={{ marginBottom: 8 }}>
        {old ? "Archived" : "Conversations"}
      </T>
      {old ? null : (
        <>
          <MenuRow icon="plus" label="New conversation" onPress={() => go(NEW_THREAD)} right={null} testID="thread-new" />
          <Rule inset={34} />
          <MenuRow icon={open ? "talk" : "check"} label="Main" sub="Where quick notes and the notification go" onPress={() => go(undefined)} right={last.has(undefined) ? <IconButton icon="trash" size={18} label="Clear the main conversation" onPress={() => remove(undefined)} testID="thread-clear" /> : null} testID="thread-main" />
        </>
      )}
      {shown.map((e) => (
        <View key={e.id}>
          <Rule inset={34} />
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <IconButton icon={open === e.id ? "check" : "talk"} size={20} label={`Open ${e.title}`} onPress={() => go(e.id)} testID={`thread-${e.id}`} />
            <View style={{ flex: 1, paddingVertical: 14, paddingLeft: 2 }}>
              <EditText v="item" value={e.title} required maxLength={80} accessibilityLabel={`Name of ${e.title}`} onSave={(title) => edits.set(e.id, { title })} />
            </View>
            <IconButton icon={old ? "undo" : "archive"} size={18} label={old ? "Bring back" : "Archive"} onPress={() => edits.set(e.id, { attrs: { archived: old ? null : true } })} />
            <IconButton icon="trash" size={18} label={`Delete ${e.title}`} onPress={() => remove(e)} />
          </View>
        </View>
      ))}
      {put.length || old ? <Button small kind="plain" label={old ? "Back" : `Archived, ${put.length}`} onPress={() => setOld(!old)} style={{ alignSelf: "flex-start", marginTop: 10 }} /> : null}
    </View>
  );
}
