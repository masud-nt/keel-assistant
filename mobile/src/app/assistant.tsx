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
import { Chip } from "../ui/Button";
import { TopBar } from "../ui/Page";
import { T } from "../ui/Text";

type Params = { compose?: string; voice?: string; focus?: string; shared?: string };

export default function AssistantScreen() {
  const c = useColors();
  const { compose, voice, focus, shared } = useLocalSearchParams<Params>();
  const { assistant } = useCore();
  const messages = useData((s) => s.messages);
  const draft = useDraft();
  const zone = useZone();
  const list = useRef<FlatList>(null);
  const rows = useMemo(() => threadOf(messages.values(), zone), [messages, zone]);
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
      void assistant.send({ text: words, focusId: useCompose.getState().focusId });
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
        <TopBar title="Keel" icon="close" />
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

function Intro() {
  return (
    <View style={{ flex: 1, justifyContent: "flex-end", paddingHorizontal: EDGE, paddingBottom: 18 }}>
      <T v="title">Say it the way it comes to mind.</T>
      <T c="ink2" style={{ marginTop: 10 }}>
        One thing or ten, in any order. Keel works out what is a task, a meeting, an idea or a decision, which project it belongs to, and when it should come back to you.
      </T>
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
