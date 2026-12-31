import { useCallback, useEffect, useMemo, useRef } from "react";
import { FlatList, ScrollView, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { Composer } from "../assistant/Composer";
import { setFocus, setText, useCompose } from "../assistant/compose";
import { DayMark, DraftView, MessageView } from "../assistant/MessageView";
import { takeShared } from "../assistant/share";
import { suggestionsFor, threadOf, type Suggestion } from "../assistant/thread";
import { useCore, useData, useDraft, useNow, useToday, useZone } from "../core/context";
import { minuteOf } from "../data/derive";
import { EDGE, useColors } from "../theme/theme";
import { openThreads } from "../assistant/Threads";
import { NEW_THREAD, threadFor } from "../assistant/talk";
import { Chip, IconButton } from "../ui/Button";
import { Icon } from "../ui/Icon";
import type { IconName } from "../ui/icons";
import { TopBar } from "../ui/Page";
import { Press } from "../ui/Press";
import { T } from "../ui/Text";

type Params = { compose?: string; voice?: string; focus?: string; shared?: string };

export default function AssistantScreen() {
  const c = useColors();
  const { compose, voice, focus, shared } = useLocalSearchParams<Params>();
  const { assistant } = useCore();
  const messages = useData((s) => s.messages);
  const writing = useDraft();
  const zone = useZone();
  const list = useRef<FlatList>(null);
  const threadId = useCompose((s) => s.threadId);
  const thread = useData((s) => (threadId ? s.entries.get(threadId) : undefined));
  const rows = useMemo(() => threadOf(messages.values(), zone, threadId), [messages, zone, threadId]);
  // An answer in another conversation shows up there.
  const draft = writing && messages.get(writing.messageId)?.thread === threadId ? writing : undefined;
  const newest = rows[0]?.type === "message" && !rows[0].message.state ? rows[0].message.id : undefined;

  useEffect(() => {
    if (focus) setFocus(focus);
    return () => setFocus(undefined);
  }, [focus]);

  useEffect(() => {
    if (shared) void takeShared();
  }, [shared]);

  const say = useCallback(
    (words: string) => {
      list.current?.scrollToOffset({ offset: 0, animated: true });
      const { focusId, threadId: open } = useCompose.getState();
      void assistant.send({ text: words, focusId, threadId: threadFor(assistant, open, words) });
    },
    [assistant],
  );
  useEffect(() => {
    if (draft?.messageId) list.current?.scrollToOffset({ offset: 0, animated: true });
  }, [draft?.messageId]);

  const start = voice ? "talk" : compose || shared || !rows.length ? "type" : undefined;
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <View style={{ zIndex: 1, backgroundColor: c.paper }}>
        <TopBar title={threadId === NEW_THREAD ? "New conversation" : (thread?.title ?? "Keel")} icon="close" right={<IconButton icon="talk" label="Conversations" onPress={openThreads} testID="open-threads" />} />
      </View>
      <KeyboardAvoidingView behavior="translate-with-padding" style={{ flex: 1 }}>
        {rows.length || draft ? (
          <FlatList
            ref={list}
            data={rows}
            inverted
            keyExtractor={(r) => r.key}
            renderItem={({ item: r }) => (r.type === "day" ? <DayMark day={r.day} /> : <MessageView m={r.message} last={r.message.id === newest} onSay={say} />)}
            ListHeaderComponent={draft ? <DraftView draft={draft} /> : undefined}
            contentContainerStyle={{ paddingHorizontal: EDGE - 4, paddingTop: 10, paddingBottom: 12 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            initialNumToRender={10}
            windowSize={9}
          />
        ) : (
          <Intro />
        )}
        <Suggestions onSay={say} />
        <Composer start={start} />
      </KeyboardAvoidingView>
    </View>
  );
}

const EXAMPLES: Array<[IconName, string]> = [
  ["list", "Call Nadia tomorrow at 3, and the invoice is urgent"],
  ["focus", "I'm boiling eggs, 6 minutes"],
  ["repeat", "Count my days without coffee"],
  ["person", "Karim's phone is 01711 000000, he's the CEO of Delta"],
  ["tool", "Make me a tool that splits a bill"],
];

function Intro() {
  return (
    <View style={{ flex: 1, justifyContent: "flex-end", paddingHorizontal: EDGE, paddingBottom: 18 }}>
      <T v="title">Say it the way it comes to mind.</T>
      <T c="ink2" style={{ marginTop: 10 }}>
        One thing or ten, in any order. Keel files it, reminds you, and brings it up in your brief. A few things to try:
      </T>
      <View style={{ marginTop: 14 }}>
        {EXAMPLES.map(([icon, text]) => (
          <Press key={text} sink={0.99} accessibilityLabel={`Try: ${text}`} onPress={() => setText(text)} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 46 }}>
            <Icon name={icon} size={18} c="ink3" />
            <T style={{ flex: 1 }}>{text}</T>
          </Press>
        ))}
      </View>
    </View>
  );
}

/** Things worth asking right now. They step aside as soon as something is being written. */
function Suggestions({ onSay }: { onSay(text: string): void }) {
  const today = useToday();
  const zone = useZone();
  const now = useNow();
  const total = useData((s) => s.entries.size);
  const writing = useCompose((s) => !!s.text || s.photos.length > 0 || s.preparing > 0 || !!s.focusId);
  const busy = !!useDraft();
  const minute = minuteOf(zone.toLocal(now).time);
  const items = useMemo(() => suggestionsFor({ minute, late: today.overdue.length, today: today.today.length, waiting: today.waiting.length, total }), [minute, today, total]);
  if (writing || busy) return null;
  const pick = (s: Suggestion) => (s.fill ? setText(s.text) : onSay(s.text));
  return (
    <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: EDGE - 4, gap: 8, paddingVertical: 8 }}>
      {items.map((s) => (
        <Chip key={s.label} label={s.label} onPress={() => pick(s)} />
      ))}
    </ScrollView>
  );
}
