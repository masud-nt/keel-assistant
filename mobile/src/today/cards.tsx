import { useEffect } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import * as Speech from "expo-speech";
import { useStore } from "zustand";
import { inEveryBrief, timeOf, type Entry } from "@pa/shared";
import { useActions } from "../core/actions";
import { useCore, useData, useDay, useIndex, useNow, useZone } from "../core/context";
import { clock, nextReason } from "../data/format";
import { heroHues, radius, useColors, type ColorName } from "../theme/theme";
import { Rich, Working } from "../ui/bits";
import { Button, Card, Dot, IconButton } from "../ui/Button";
import { Icon } from "../ui/Icon";
import type { IconName } from "../ui/icons";
import { Press } from "../ui/Press";
import { openMove } from "../ui/sheets";
import { T } from "../ui/Text";
import { plainText } from "../util/text";

/** The one thing to do now. The only dark block on the page, so it is read first. */
export function NextUpCard({ e }: { e: Entry }) {
  const c = useColors();
  const zone = useZone();
  const now = useNow();
  const index = useIndex();
  const actions = useActions();
  const time = timeOf(e, zone);
  const project = index.projectOf(e.id);
  const event = e.kind === "event";
  const { text: why, hot } = nextReason(e, now, zone);
  const action = (label: string, icon: IconName, onPress: () => void, main = false) => (
    <Press key={label} testID={`next-${label.toLowerCase()}`} onPress={onPress} accessibilityLabel={`${label}: ${e.title}`} style={{ flex: main ? 1.25 : 1, height: 46, borderRadius: 23, backgroundColor: main ? c.onHero : c.heroField, flexDirection: "row", gap: 7, alignItems: "center", justifyContent: "center" }}>
      <Icon name={icon} size={17} color={main ? c.hero : c.onHero} weight={2.2} />
      <T v="label" style={{ color: main ? c.hero : c.onHero }}>
        {label}
      </T>
    </Press>
  );
  return (
    <Press testID="next-up" sink={0.99} accessibilityLabel={`${why}: ${e.title}`} onPress={() => router.push({ pathname: "/item/[id]", params: { id: e.id } })} style={{ backgroundColor: c.hero, borderRadius: 26, padding: 20, paddingBottom: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
        {hot ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: "#FF8268" }} /> : null}
        <T v="label" c="onHero2" num style={{ flex: 1 }}>
          {why}
        </T>
        {time ? (
          <T v="label" c="onHero" num>
            {clock(time)}
          </T>
        ) : null}
      </View>
      <T v="title" c="onHero" lines={3} style={{ marginTop: 8 }}>
        {e.title}
      </T>
      {project ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginTop: 7 }}>
          <Dot color={heroHues[index.hueOf(project.id)]} />
          <T v="label" c="onHero2" lines={1}>
            {project.title}
          </T>
        </View>
      ) : null}
      <View style={{ flexDirection: "row", gap: 8, marginTop: 18 }}>
        {event ? null : action("Done", "check", () => actions.toggle(e), true)}
        {event ? action("Notes", "note", () => router.push({ pathname: "/item/[id]", params: { id: e.id } }), true) : action("Focus", "focus", () => router.push({ pathname: "/focus/[id]", params: { id: e.id } }))}
        {action(event ? "Move" : "Later", "move", () => openMove([e.id]))}
      </View>
    </Press>
  );
}

/** The morning brief. It starts writing itself when it comes on screen. */
export function BriefCard({ onClose }: { onClose(): void }) {
  const { brief } = useCore();
  const day = useDay();
  const { text, top, state, day: written } = useStore(brief.store);
  const entries = useData((s) => s.entries);
  useEffect(() => {
    void brief.write();
    return () => void Speech.stop();
  }, [brief, day]);
  const current = written === day;
  const chosen = current ? top.flatMap((id) => entries.get(id) ?? []).filter((e) => !e.deleted_at) : [];
  // Whatever the assistant wrote, these are always here. That was promised.
  const items = current ? [...chosen, ...[...entries.values()].filter((e) => !e.deleted_at && inEveryBrief(e) && !top.includes(e.id))] : [];
  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 9, marginTop: -8, marginRight: -10 }}>
        <Icon name="sunrise" size={18} c="ink2" />
        <T v="label" c="ink2" style={{ flex: 1 }}>
          Your brief
        </T>
        {current && state !== "writing" && text ? (
          <IconButton
            icon="speaker"
            label="Read it aloud"
            size={19}
            onPress={async () => {
              if (await Speech.isSpeakingAsync()) await Speech.stop();
              else Speech.speak(plainText(text), { language: "en-US", rate: 1 });
            }}
          />
        ) : null}
        <IconButton icon="close" label="Close the brief" size={19} testID="brief-close" onPress={onClose} />
      </View>
      {current && text ? <Rich text={text} /> : <Working />}
      {items.length ? (
        <View style={{ marginTop: 14, gap: 10 }}>
          {items.map((e, i) => (
            <Press key={e.id} sink={0.99} accessibilityLabel={e.title} onPress={() => router.push({ pathname: "/item/[id]", params: { id: e.id } })} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
              <Numeral n={i + 1} done={e.status === "done"} />
              <T v="item" lines={2} c={e.status === "done" ? "ink3" : "ink"} style={[{ flex: 1 }, e.status === "done" && { textDecorationLine: "line-through" }]}>
                {e.title}
              </T>
            </Press>
          ))}
        </View>
      ) : null}
      {state === "local" && current ? (
        <T v="small" c="ink3" style={{ marginTop: 12 }}>
          Written on your phone. The assistant couldn&apos;t be reached.
        </T>
      ) : null}
    </Card>
  );
}

function Numeral({ n, done }: { n: number; done: boolean }) {
  const c = useColors();
  return (
    <View style={{ width: 26, height: 26, borderRadius: 9, backgroundColor: c.field, alignItems: "center", justifyContent: "center" }}>
      {done ? <Icon name="check" size={15} c="ink2" weight={2.6} /> : <T v="label" num style={{ fontWeight: "600" }}>{n}</T>}
    </View>
  );
}

/** A quiet card that leads somewhere. */
export function PromptCard({ icon, title, text, action, onPress, tint = "surface", testID }: { icon: IconName; title: string; text: string; action: string; onPress(): void; tint?: ColorName; testID?: string }) {
  const c = useColors();
  return (
    <View style={{ backgroundColor: c[tint], borderRadius: radius.card, padding: 18, flexDirection: "row", gap: 14, alignItems: "center" }}>
      <Icon name={icon} size={22} c="ink2" />
      <View style={{ flex: 1 }}>
        <T v="item">{title}</T>
        <T v="small" c="ink2" style={{ marginTop: 2 }}>
          {text}
        </T>
      </View>
      <Button small kind="primary" label={action} onPress={onPress} testID={testID} />
    </View>
  );
}
