import { memo, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import Swipeable, { SwipeDirection, type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated from "react-native-reanimated";
import { isActionable, isClosed, type Entry, type Zone } from "@pa/shared";
import type { Actions } from "../core/actions";
import { dueLabel, kindName } from "../data/format";
import { useColors } from "../theme/theme";
import { Dot } from "./Button";
import { haptic } from "./haptics";
import { Icon } from "./Icon";
import { kindIcon, type IconName } from "./icons";
import { Press } from "./Press";
import { T } from "./Text";

/** Long enough to see the tick land before the row leaves. */
const TICK_MS = 260;

export function CheckCircle({ done, tone, size = 23 }: { done: boolean; tone?: "urgent" | "high"; size?: number }) {
  const c = useColors();
  const ring = tone === "urgent" ? c.urgent : tone === "high" ? c.ink : c.faint;
  return (
    <Animated.View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: tone && !done ? 2.2 : 1.8,
        borderColor: done ? c.ink : ring,
        backgroundColor: done ? c.ink : "transparent",
        alignItems: "center",
        justifyContent: "center",
        transitionProperty: ["backgroundColor", "borderColor"],
        transitionDuration: 140,
      }}
    >
      {done ? <Icon name="check" size={size * 0.62} c="onInk" weight={3} /> : null}
    </Animated.View>
  );
}

export type ItemRowProps = {
  /** What a person does in the project this list is about. */
  role?: string;
  e: Entry;
  /** The day the surrounding list is about. */
  day: string;
  zone: Zone;
  actions: Actions;
  project?: Entry;
  hue?: string;
  photo?: boolean;
  /** Set where the project is already clear. */
  hideProject?: boolean;
  /** Opens the sheet for moving items. Passed in so rows don't need to know about sheets. */
  onMove?(ids: string[]): void;
  onMenu?(id: string): void;
  /** What the row lies on, when that isn't the page itself. */
  back?: string;
};

/** One item in a list. Tap to open, tick to finish, swipe right to finish, swipe left to move, hold for more. */
export const ItemRow = memo(function ItemRow({ e, day, zone, actions, project, hue, photo, hideProject, role, onMove, onMenu, back }: ItemRowProps) {
  const c = useColors();
  const swipe = useRef<SwipeableMethods>(null);
  const closed = isClosed(e);
  const doable = isActionable(e) && e.kind !== "event";
  // Lists reuse rows, and a repeating item comes back unfinished, so a tick counts for this version of this item only.
  const version = `${e.id} ${e.updated_at}`;
  const [ticked, setTicked] = useState<string>();
  /** Finishes what was ticked. Waits a moment, so the tick is seen before the row goes. */
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; finish(): void }>(undefined);
  useEffect(
    () => () => {
      // Leaving the page right after ticking still counts.
      clearTimeout(pending.current?.timer);
      pending.current?.finish();
    },
    [],
  );

  const tick = () => {
    if (closed) return actions.toggle(e);
    if (ticked === version) return;
    setTicked(version);
    const finish = () => {
      pending.current = undefined;
      actions.toggle(e);
    };
    pending.current = { timer: setTimeout(finish, TICK_MS), finish };
  };
  const done = closed || ticked === version;
  const due = closed ? undefined : dueLabel(e, day, zone);
  const people = Array.isArray(e.attrs?.people) ? (e.attrs.people as string[]) : [];
  const steps = Array.isArray(e.attrs?.steps) ? (e.attrs.steps as Array<{ done?: boolean }>) : [];
  const meta = [
    !hideProject && project ? project.title : undefined,
    e.status === "waiting" ? (people.length ? `Waiting on ${people[0]}` : "Waiting") : undefined,
    steps.length ? `${steps.filter((s) => s.done).length}/${steps.length}` : undefined,
    !doable && !["event", "image"].includes(e.kind) ? role || kindName(e.kind) : undefined,
  ].filter(Boolean);
  const icons: IconName[] = [...(e.attrs?.repeat ? ["repeat" as const] : []), ...(e.remind_at && !closed ? ["bell" as const] : []), ...(photo ? ["image" as const] : [])];

  // A bell on a line of its own says little. Next to the time it says enough.
  const loneBell = !!due && !meta.length && icons.length === 1 && icons[0] === "bell";

  const row = (
    <Press
      testID={`item-${e.id}`}
      sink={0.99}
      accessibilityLabel={[e.title, ...meta, due?.text].filter(Boolean).join(", ")}
      onPress={() => router.push({ pathname: "/item/[id]", params: { id: e.id } })}
      onLongPress={
        onMenu
          ? () => {
              haptic("press");
              onMenu(e.id);
            }
          : undefined
      }
      style={{ flexDirection: "row", alignItems: "flex-start", backgroundColor: back ?? c.paper, minHeight: 56, paddingVertical: 8 }}
    >
      {doable ? (
        <Press onPress={tick} testID={`check-${e.id}`} sink={0.85} accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={done ? `Reopen ${e.title}` : `Finish ${e.title}`} hitSlop={8} style={{ width: 36, height: 38, justifyContent: "center" }}>
          <CheckCircle done={done} tone={e.priority === "urgent" || e.priority === "high" ? e.priority : undefined} />
        </Press>
      ) : (
        <View style={{ width: 36, height: 38, justifyContent: "center" }}>
          {e.kind === "event" ? <View style={{ width: 5, height: 24, borderRadius: 2.5, marginLeft: 9, backgroundColor: hue ?? c.ink }} /> : <Icon name={kindIcon(e.kind)} size={21} c="ink3" />}
        </View>
      )}
      <View style={{ flex: 1, minHeight: 38, justifyContent: "center" }}>
        <T v="item" c={done ? "ink3" : "ink"} lines={2} style={done ? { textDecorationLine: "line-through" } : undefined}>
          {e.title}
        </T>
        {(meta.length || icons.length) && !loneBell ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
            {!hideProject && project && hue ? <Dot color={done ? c.faint : hue} size={8} /> : null}
            {meta.length ? (
              <T v="small" c="ink3" lines={1} style={{ flexShrink: 1 }}>
                {meta.join(" · ")}
              </T>
            ) : null}
            {icons.map((name) => (
              <Icon key={name} name={name} size={13} c="ink3" />
            ))}
          </View>
        ) : null}
      </View>
      {due ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginLeft: 12, marginTop: 10 }}>
          {loneBell ? <Icon name="bell" size={13} c="ink3" /> : null}
          <T v="label" num c={due.late ? "urgent" : "ink2"} lines={1}>
            {due.text}
          </T>
        </View>
      ) : null}
    </Press>
  );

  if (!doable || closed) return row;
  return (
    <Swipeable
      ref={swipe}
      friction={1.4}
      overshootFriction={6}
      leftThreshold={64}
      rightThreshold={64}
      renderLeftActions={() => (
        <View style={{ width: 92, backgroundColor: c.ink, borderRadius: 16, marginVertical: 4, alignItems: "center", justifyContent: "center" }}>
          <Icon name="check" c="onInk" weight={2.6} />
        </View>
      )}
      renderRightActions={() => (
        <View style={{ width: 92, backgroundColor: c.field, borderRadius: 16, marginVertical: 4, alignItems: "center", justifyContent: "center" }}>
          <Icon name="move" />
        </View>
      )}
      onSwipeableWillOpen={(direction) => {
        swipe.current?.close();
        if (direction === SwipeDirection.RIGHT) tick();
        else onMove?.([e.id]);
      }}
    >
      {row}
    </Swipeable>
  );
});

