import { memo } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import * as Clipboard from "expo-clipboard";
import Animated, { FadeIn, FadeInDown, LinearTransition } from "react-native-reanimated";
import { isTracked, type Change, type Receipt } from "@pa/shared";
import { useCore, useData, useDay, useNow, useZone } from "../core/context";
import { changeLine, dayTitle, type ChangeLine } from "../data/format";
import type { LocalMessage } from "../data/storage";
import { radius, useColors } from "../theme/theme";
import { Rich, Rule, Working } from "../ui/bits";
import { Button } from "../ui/Button";
import { haptic } from "../ui/haptics";
import { Icon } from "../ui/Icon";
import type { IconName } from "../ui/icons";
import { showToast } from "../ui/overlay";
import { Photo } from "../ui/Photo";
import { Press } from "../ui/Press";
import { T } from "../ui/Text";
import { ToolCard } from "../tool/ToolView";
import { TrackCard } from "../track/TrackCard";
import { plainText } from "../util/text";
import type { Draft } from "./assistant";
import { BlockView } from "./Blocks";
import { resetsAt, waitingText } from "./problems";

const MARKS: Record<ChangeLine["mark"], IconName> = { add: "plus", done: "check", move: "move", remind: "bell", edit: "edit", remove: "trash" };

export function DayMark({ day }: { day: string }) {
  const today = useDay();
  return (
    <T v="small" c="ink3" center num style={{ paddingTop: 18, paddingBottom: 6 }}>
      {dayTitle(day, today)}
    </T>
  );
}

const copy = (text: string) => {
  haptic("press");
  void Clipboard.setStringAsync(text).then(() => showToast("Copied"));
};

/** One message of the conversation. */
export const MessageView = memo(function MessageView({ m, last, onSay }: { m: LocalMessage; /** The latest answer, whose choices can still be picked. */ last: boolean; onSay(text: string): void }) {
  return m.role === "user" ? <Mine m={m} /> : <Answer m={m} last={last} onSay={onSay} />;
});

function Mine({ m }: { m: LocalMessage }) {
  const c = useColors();
  const { assistant, data } = useCore();
  const now = useNow();
  const zone = useZone();
  const entries = useData((s) => s.entries);
  // Once answered, the photos are memories of their own.
  const stored = m.state ? [] : [...entries.values()].filter((e) => e.kind === "image" && e.source_message === m.id && !e.deleted_at);
  const count = (m.photos?.length ?? 0) || stored.length;
  const size = count === 1 ? 200 : 116;
  return (
    <View style={{ alignItems: "flex-end", paddingVertical: 7 }}>
      {count ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 6, marginBottom: m.content ? 6 : 0, maxWidth: 250 }}>
          {m.photos?.map((p) => <Image key={p.uri} source={p.thumb} contentFit="cover" style={{ width: size, height: size, borderRadius: 16, backgroundColor: c.field }} />)}
          {stored.map((e) => (
            <Photo key={e.id} e={e} size={size} round={16} />
          ))}
        </View>
      ) : null}
      {m.content ? (
        <Press sink={0.99} onLongPress={() => copy(m.content)} accessibilityRole="text" accessibilityLabel={`You: ${m.content}`} style={{ maxWidth: "86%", backgroundColor: c.field, borderRadius: 20, borderBottomRightRadius: 7, paddingHorizontal: 15, paddingVertical: 10 }}>
          <T style={{ lineHeight: 22 }}>{m.content}</T>
        </Press>
      ) : null}
      {m.state === "queued" ? (
        <View style={{ alignItems: "flex-end", marginTop: 6, maxWidth: "86%" }}>
          <T v="small" c="ink2" style={{ textAlign: "right" }}>
            {waitingText(m.problem, resetsAt(zone, now))}
          </T>
          {m.problem ? (
            <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
              <Button small kind="plain" label="Delete" onPress={() => data.dropMessage(m.id)} />
              <Button small icon="retry" label="Try now" onPress={() => void assistant.resume()} testID="retry" />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function Answer({ m, last, onSay }: { m: LocalMessage; last: boolean; onSay(text: string): void }) {
  const text = m.content.trim();
  const blocks = m.receipt?.blocks ?? [];
  return (
    <View style={{ paddingVertical: 7, gap: 10 }}>
      {m.receipt?.changes.length ? <ReceiptCard receipt={m.receipt} messageId={m.id} /> : null}
      {m.receipt && !m.receipt.undone ? <Live changes={m.receipt.changes} last={last} /> : null}
      {text ? (
        <Press sink={1} onLongPress={() => copy(plainText(text))} accessibilityRole="text" accessibilityLabel={`Keel: ${plainText(text)}`}>
          <Rich text={text} />
        </Press>
      ) : null}
      {blocks.map((b, i) => (
        <BlockView key={i} block={b} onSay={last ? onSay : undefined} />
      ))}
    </View>
  );
}

/** What the answer set going, live. */
function Live({ changes, last }: { changes: Change[]; last: boolean }) {
  const entries = useData((s) => s.entries);
  const ids = [...new Set(changes.flatMap((x) => x.entry_id ?? []))];
  return (
    <>
      {ids.flatMap((id) => {
        const e = entries.get(id);
        // A tool is a page of its own. Further up in the conversation the line above leads to it.
        if (e?.kind === "tool" && !e.deleted_at && last) return [<ToolCard key={id} e={e} />];
        return e && isTracked(e) ? [<TrackCard key={id} e={e} />] : [];
      })}
    </>
  );
}

/** What an answer changed, line by line, with a way to take all of it back. */
export function ReceiptCard({ receipt, messageId }: { receipt: Pick<Receipt, "changes" | "undone">; /** Left out while the answer is still coming in. */ messageId?: string }) {
  const c = useColors();
  const { assistant } = useCore();
  const undone = !!receipt.undone;
  const shown = receipt.changes.filter((x) => x.op !== "linked" && x.op !== "kind_registered");
  if (!shown.length) return null;
  return (
    <Animated.View layout={LinearTransition.duration(180)} style={{ backgroundColor: c.surface, borderRadius: radius.card, overflow: "hidden" }}>
      <View style={{ paddingHorizontal: 14, paddingVertical: 6 }}>
        {shown.map((x, i) => (
          <Animated.View key={i} entering={messageId ? undefined : FadeInDown.duration(220)}>
            {i ? <Rule inset={38} /> : null}
            <ChangeRow change={x} undone={undone} />
          </Animated.View>
        ))}
      </View>
      {messageId ? (
        <>
          <Rule />
          {undone ? (
            <T v="label" c="ink3" style={{ paddingHorizontal: 16, paddingVertical: 13 }}>
              Taken back
            </T>
          ) : (
            <Press
              testID="undo"
              sink={1}
              accessibilityLabel="Undo these changes"
              onPress={() => {
                haptic("warn");
                assistant.undo(messageId);
              }}
              style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, height: 44 }}
            >
              <Icon name="undo" size={16} c="ink2" />
              <T v="label" c="ink2">
                Undo
              </T>
            </Press>
          )}
        </>
      ) : null}
    </Animated.View>
  );
}

function ChangeRow({ change, undone }: { change: Change; undone: boolean }) {
  const c = useColors();
  const today = useDay();
  const zone = useZone();
  const entry = useData((s) => (change.entry_id ? s.entries.get(change.entry_id) : undefined));
  const line = changeLine(change, today, zone, entry);
  const open = entry && !entry.deleted_at && !undone ? () => router.push({ pathname: entry.kind === "project" ? "/project/[id]" : "/item/[id]", params: { id: entry.id } }) : undefined;
  return (
    <Press sink={open ? 0.99 : 1} onPress={open} disabled={false} accessibilityRole={open ? "button" : "text"} accessibilityLabel={`${line.title}. ${line.detail}`} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, minHeight: 52 }}>
      <View style={{ width: 26, height: 26, borderRadius: 9, backgroundColor: undone ? c.field : c.ink, alignItems: "center", justifyContent: "center" }}>
        <Icon name={MARKS[line.mark]} size={15} c={undone ? "ink3" : "onInk"} weight={2.4} />
      </View>
      <View style={{ flex: 1 }}>
        <T v="item" lines={2} c={undone ? "ink3" : "ink"} style={undone ? { textDecorationLine: "line-through" } : undefined}>
          {line.title}
        </T>
        <T v="small" c={undone ? "ink3" : change.unread ? "urgent" : "ink2"} num lines={change.unread ? 3 : 2} style={{ marginTop: 1 }}>
          {line.detail}
        </T>
      </View>
      {open ? <Icon name="chevronRight" size={17} c="faint" /> : null}
    </Press>
  );
}

/** The answer while it is being written. Changes show up the moment they are decided. */
export function DraftView({ draft }: { draft: Draft }) {
  const quiet = !draft.text && !draft.changes.length && !draft.blocks.length;
  return (
    <Animated.View entering={FadeIn.duration(160)} style={{ paddingVertical: 7, gap: 10 }} accessibilityLiveRegion="polite">
      {draft.changes.length ? <ReceiptCard receipt={{ changes: draft.changes }} /> : null}
      {draft.text ? <Rich text={draft.text} /> : null}
      {draft.blocks.map((b, i) => (
        <BlockView key={i} block={b} />
      ))}
      {quiet || !draft.text ? <Working /> : null}
    </Animated.View>
  );
}

