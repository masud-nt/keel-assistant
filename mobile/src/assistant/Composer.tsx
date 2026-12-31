import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Keyboard, Linking, ScrollView, View } from "react-native";
import { Image } from "expo-image";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStore } from "zustand";
import { useCore, useData } from "../core/context";
import { pickFromCamera, pickFromLibrary } from "../media/expoMedia";
import { EDGE, useColors } from "../theme/theme";
import { Field, MenuRow, Working, type InputRef } from "../ui/bits";
import { Button, Chip, IconButton } from "../ui/Button";
import { haptic } from "../ui/haptics";
import { Icon } from "../ui/Icon";
import { closeSheet, openSheet, showToast } from "../ui/overlay";
import { Press } from "../ui/Press";
import { T } from "../ui/Text";
import type { Dictation, VoiceProblem } from "../voice/dictation";
import { conversationFor, dictationFor } from "../voice/expo";
import type { Conversation } from "../voice/conversation";
import { hintsFrom, threadFor } from "./talk";
import { addPhotos, addText, MAX_PHOTOS, MAX_TEXT, removePhoto, setFocus, setText, takeCompose, useCompose } from "./compose";

/** What went wrong with "server" stands where the words would have been, because the recording is still there. */
const PROBLEMS: Record<Exclude<VoiceProblem, "server">, string> = {
  permission: "Keel needs the microphone to listen",
  silence: "Didn't hear anything",
  broken: "The microphone isn't available right now",
};

/** Where the user writes, talks or shows something. `start` opens it ready for one of those. */
export function Composer({ start }: { start?: "type" | "talk" }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const core = useCore();
  const { assistant, data } = core;
  const { text, photos, preparing, focusId } = useCompose();
  const about = useData((s) => (focusId ? s.entries.get(focusId) : undefined));
  const input = useRef<InputRef>(null);
  const dictation = useMemo(() => dictationFor(core), [core]);
  const mode = useStore(dictation.store, (s) => s.mode);
  const conversation = useMemo(() => conversationFor(core), [core]);
  const phase = useStore(conversation.store, (s) => s.phase);
  const ready = (!!text.trim() || photos.length > 0) && !preparing;

  const talk = useCallback(() => {
    haptic("press");
    Keyboard.dismiss();
    if (data.get().prefs.voice === "conversation") conversation.start();
    else void dictation.start(hintsFrom(data));
  }, [data, dictation, conversation]);

  useEffect(() => {
    if (start === "talk") talk();
    // Only when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => conversation.stop(), [conversation]);
  useEffect(() => () => void dictation.leave().then((said) => said && addText(said)), [dictation]);
  useEffect(
    () =>
      dictation.store.subscribe(({ problem }, before) => {
        if (!problem || problem === before.problem || problem === "server") return;
        // Someone who is thinking isn't told so.
        if (problem === "silence" && conversation.store.getState().phase !== "off") return;
        showToast(PROBLEMS[problem], problem === "permission" ? { label: "Settings", run: () => void Linking.openSettings() } : undefined);
      }),
    [dictation, conversation],
  );

  const send = () => {
    if (!useCompose.getState().text.trim() && !useCompose.getState().photos.length) return;
    haptic();
    const { threadId, ...said } = takeCompose();
    void assistant.send({ ...said, threadId: threadFor(assistant, threadId, said.text) });
  };
  const finish = async (andSend: boolean) => {
    const { text: said } = await dictation.stop();
    if (!said) return;
    addText(said);
    if (andSend) send();
    else setTimeout(() => input.current?.focus(), 60);
  };

  const { progress } = useReanimatedKeyboardAnimation();
  const room = useAnimatedStyle(() => ({ paddingBottom: 10 + insets.bottom * (1 - progress.get()) }));
  return (
    <Animated.View style={[{ paddingHorizontal: EDGE - 8, paddingTop: 4, backgroundColor: c.paper }, room]}>
      {about || photos.length || preparing ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, paddingHorizontal: 6, paddingBottom: 9 }}>
          {about ? <Chip label={`About ${about.title}`} onClear={() => setFocus(undefined)} /> : null}
          {photos.map((p) => (
            <View key={p.uri}>
              <Image source={p.thumb} contentFit="cover" style={{ width: 62, height: 62, borderRadius: 14, backgroundColor: c.field }} />
              <Press onPress={() => removePhoto(p.uri)} accessibilityLabel="Remove photo" hitSlop={10} style={{ position: "absolute", top: -6, right: -6, width: 24, height: 24, borderRadius: 12, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}>
                <Icon name="close" size={14} c="onInk" weight={2.6} />
              </Press>
            </View>
          ))}
          {preparing ? <Working width={34} /> : null}
        </View>
      ) : null}
      <View style={{ backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, borderRadius: 27 }}>
        {phase !== "off" ? (
          <Talking dictation={dictation} conversation={conversation} />
        ) : mode === "idle" ? (
          <View style={{ flexDirection: "row", alignItems: "flex-end", padding: 4 }}>
            <IconButton icon="plus" label="Add a photo" onPress={() => openSheet(<PhotoSheet room={MAX_PHOTOS - photos.length} />)} disabled={photos.length >= MAX_PHOTOS} testID="add-photo" />
            <Field
              ref={input}
              testID="compose"
              autoFocus={start === "type"}
              value={text}
              onChangeText={setText}
              placeholder="Tell Keel anything"
              multiline
              maxLength={MAX_TEXT}
              textAlignVertical="center"
              style={{ flex: 1, minHeight: 44, maxHeight: 172, paddingTop: 11, paddingBottom: 11, paddingHorizontal: 4 }}
            />
            {ready ? <IconButton icon="arrowUp" label="Send" filled onPress={send} testID="send" /> : <IconButton icon="mic" label="Talk" filled onPress={talk} testID="talk" />}
          </View>
        ) : (
          <Listening dictation={dictation} onCancel={() => dictation.cancel()} onEdit={() => void finish(false)} onSend={() => void finish(true)} />
        )}
      </View>
    </Animated.View>
  );
}

/** The composer in a conversation: whose turn it is. */
function Talking({ dictation, conversation }: { dictation: Dictation; conversation: Conversation }) {
  const phase = useStore(conversation.store, (s) => s.phase);
  const { text, mode } = useStore(dictation.store);
  const label = { off: "", listening: mode === "reading" ? "Writing it down" : "Listening. I send it when you pause.", thinking: "Sorting that out", speaking: "" }[phase];
  return (
    <Animated.View entering={FadeIn.duration(140)} style={{ padding: 4 }}>
      <T c={text && phase === "listening" ? "ink" : "ink3"} accessibilityLiveRegion="polite" style={{ paddingHorizontal: 15, paddingTop: 12, paddingBottom: 6 }}>
        {(phase === "listening" && text) || label || "Answering"}
      </T>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <IconButton icon="close" label="End the conversation" onPress={conversation.stop} testID="talk-end" />
        <View style={{ flex: 1, height: 44, justifyContent: "center", paddingHorizontal: 6 }}>{phase === "listening" && mode !== "reading" ? <Wave dictation={dictation} /> : <Working width={60} />}</View>
        {phase === "speaking" ? <IconButton icon="mic" label="Let me talk" filled onPress={conversation.interrupt} testID="talk-interrupt" /> : <IconButton icon="arrowUp" label="Send now" filled disabled={phase !== "listening" || !text} onPress={conversation.now} testID="talk-now" />}
      </View>
    </Animated.View>
  );
}

/** The composer while it is listening: what was heard so far, and how loud it is now. */
function Listening({ dictation, onCancel, onEdit, onSend }: { dictation: Dictation; onCancel(): void; onEdit(): void; onSend(): void }) {
  const { mode, text } = useStore(dictation.store);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const label = {
    idle: "",
    starting: "One moment",
    listening: "Listening",
    recording: "Recording. Tap the arrow when you're done.",
    reading: "Writing it down",
    paused: "Stopped listening",
    kept: "That couldn't be written down yet. The recording is kept, so you can try again.",
  }[mode];
  const busy = mode === "starting" || mode === "reading";
  return (
    <Animated.View entering={FadeIn.duration(140)} style={{ padding: 4 }}>
      <ScrollView ref={scroll} style={{ maxHeight: 190 }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })} contentContainerStyle={{ paddingHorizontal: 15, paddingTop: 12, paddingBottom: 6 }}>
        <T c={text ? "ink" : "ink3"} accessibilityLiveRegion="polite">
          {text || label}
        </T>
      </ScrollView>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <IconButton icon="close" label="Stop and throw away" onPress={onCancel} testID="voice-cancel" />
        <View style={{ flex: 1, height: 44, justifyContent: "center", paddingHorizontal: 6 }}>
          {busy ? <Working width={60} /> : mode === "kept" ? <Button small label="Try again" onPress={onEdit} testID="voice-again" style={{ alignSelf: "flex-start" }} /> : <Wave dictation={dictation} />}
        </View>
        {text ? <IconButton icon="edit" label="Stop and edit" onPress={onEdit} disabled={busy} testID="voice-edit" /> : null}
        <IconButton icon="arrowUp" label="Stop and send" filled onPress={onSend} disabled={busy} testID="voice-send" />
      </View>
    </Animated.View>
  );
}

const BARS = 26;

/** Loudness over the last moments, moving from right to left. */
function Wave({ dictation }: { dictation: Dictation }) {
  const [levels, setLevels] = useState<number[]>(() => Array<number>(BARS).fill(0));
  useEffect(() => dictation.store.subscribe((s, before) => s.level !== before.level && setLevels((xs) => [...xs.slice(1), s.level])), [dictation]);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: 30 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {levels.map((v, i) => (
        <Bar key={i} level={v} />
      ))}
    </View>
  );
}
function Bar({ level }: { level: number }) {
  const c = useColors();
  const height = useSharedValue(3);
  useEffect(() => {
    height.set(withTiming(3 + level * 25, { duration: 90 }));
  }, [level, height]);
  const style = useAnimatedStyle(() => ({ height: height.get() }));
  return <Animated.View style={[{ width: 3, borderRadius: 1.5, backgroundColor: c.ink }, style]} />;
}

function PhotoSheet({ room }: { room: number }) {
  const pick = async (from: () => ReturnType<typeof pickFromCamera>) => {
    closeSheet();
    const picked = await from().catch((e) => {
      console.warn("picker failed", e instanceof Error ? e.message : e);
      showToast("The photos couldn't be opened");
      return [];
    });
    if (picked) void addPhotos(picked);
    else showToast("Keel isn't allowed to use the camera", { label: "Settings", run: () => void Linking.openSettings() });
  };
  return (
    <View>
      <MenuRow icon="camera" label="Take a photo" onPress={() => void pick(pickFromCamera)} right={null} testID="photo-camera" />
      <MenuRow icon="image" label="Choose photos" sub={`Up to ${room}`} onPress={() => void pick(() => pickFromLibrary(room))} right={null} testID="photo-library" />
    </View>
  );
}
