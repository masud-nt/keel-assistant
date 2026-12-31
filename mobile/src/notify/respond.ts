import { addDays, dayOf, isClosed, markCheck, trackerOf, zoneFor, type Check, type Entry, type Zone } from "@pa/shared";
import type { Core } from "../core/core";
import type { LocalMessage } from "../data/storage";
import { plainText } from "../util/text";
import type { Planned, Snooze } from "./plan";

/** What someone did with a notification. */
export type Reply = {
  action: string;
  entryId?: string;
  open?: string;
  turn?: string;
  /** The dose or habit it rang for. */
  slot?: Planned["slot"];
  /** Typed straight into the notification. */
  text?: string;
  /** Tells one tap from the next: Android can report the same one twice. */
  key?: string;
};

const HOUR = 3_600_000;
/** When each tap was answered. */
const handled = new Map<string, number>();
/** Two reports of one tap come this close together. The quick capture stays, so a later tap on it is a new one. */
const SAME_TAP = 2000;

/** Does what was asked, and returns the page to open if there is one. */
export async function respond(core: Core, r: Reply): Promise<string | undefined> {
  const { data, edits, assistant } = core;
  const now = data.now().getTime();
  if (r.key) {
    const before = handled.get(r.key);
    if (before !== undefined && (r.action !== "open" || now - before < SAME_TAP)) return undefined;
    handled.set(r.key, now);
  }
  const zone = zoneFor(data.get().settings.tz);
  if (r.action === "capture") {
    if (r.text?.trim()) await assistant.send({ text: r.text });
    return undefined;
  }
  if (r.entryId && r.action !== "open") {
    const e = data.get().entries.get(r.entryId);
    if (e && r.slot && trackerOf(e) === "check" && r.action === "done") {
      // The one that rang, also when an earlier one is still open or it is past midnight by now.
      const check = e.attrs!.check as Check;
      if (check.slots[r.slot.i]) edits.set(e.id, { attrs: { check: markCheck(check, r.slot.day, r.slot.i, 1) } });
      return undefined;
    }
    const day = e && dayOf(e, zone);
    // This turn was done, or moved, since it rang.
    if (!e || (e.attrs?.repeat && r.turn && day && day > r.turn)) return undefined;
    if (r.action === "done") edits.done([e.id]);
    if (r.action === "snooze") {
      const l = zone.toLocal(now + HOUR);
      const until = zone.toIso(l.date, l.time);
      edits.set(e.id, e.attrs?.repeat && day ? { attrs: { snooze: { until, for: day } satisfies Snooze } } : { remind_at: until });
    }
    if (r.action === "tomorrow") {
      const hour = e.remind_at && e.kind !== "event" ? zone.toLocal(e.remind_at).time : undefined;
      edits.act([{ do: "edit", id: e.id, day: addDays(zone.toLocal(now).date, 1), ...(hour ? { remind: hour } : {}) }]);
    }
    return undefined;
  }
  if (r.entryId) return `/item/${r.entryId}`;
  return { brief: "/?brief=1", review: "/review", capture: "/assistant?compose=1" }[r.open ?? ""] ?? "/";
}

/** Which of the notifications on screen no longer say anything, because their item is finished, gone, or on a later day by now. */
export function outdated(shown: Array<{ id: string; entryId?: string; turn?: string }>, entries: ReadonlyMap<string, Entry>, zone: Zone): string[] {
  return shown.flatMap(({ id, entryId, turn }) => {
    if (!entryId) return [];
    const e = entries.get(entryId);
    const day = e && dayOf(e, zone);
    return !e || e.deleted_at || isClosed(e) || (turn && day && day > turn) ? [id] : [];
  });
}

/** What the quick capture says once something was written into it. */
export function captured(core: Core): string {
  const last = [...core.data.get().messages.values()].filter((m) => !m.deleted_at && !m.thread).reduce<LocalMessage | undefined>((a, b) => (a && a.created_at > b.created_at ? a : b), undefined);
  if (last?.role !== "assistant") return "Noted. Keel sorts it as soon as it can.";
  const titles = [...new Set((last.receipt?.changes ?? []).flatMap((c) => c.title ?? []))].join(", ");
  return plainText(last.content).trim() || (titles ? `Saved: ${titles}` : "Noted.");
}

/** Notifications that manage themselves. */
export const OWN = { capture: "capture", focus: "focus" } as const;

/** What has to be scheduled and cancelled to get from what the phone has to what it should have. */
export function difference(planned: Planned[], scheduled: string[], doubtful = false): { add: Planned[]; cancel: string[] } {
  const [want, have] = [new Set(planned.map((p) => p.id)), new Set(scheduled)];
  return { add: doubtful ? planned : planned.filter((p) => !have.has(p.id)), cancel: scheduled.filter((id) => !want.has(id) && !Object.values<string>(OWN).includes(id)) };
}
