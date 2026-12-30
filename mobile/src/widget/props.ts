import { addDays, dayOf, isActionable, isClosed, timeOf, weekdayOf, type Entry, type Zone } from "@pa/shared";
import { isOver, overAt, todayOf } from "../data/derive";
import { clock } from "../data/format";
import type { Look, NextUpProps } from "./NextUp";

/** On a small widget the message field covers the last one. */
const SHOWN = 4;
/** How long the widget goes on by itself. */
const DAYS = 6;

type Entries = ReadonlyMap<string, Entry>;
type ColorOf = (id: string) => string;

function lookAt(entries: Entries, now: Date, zone: Zone, colorOf: ColorOf): Omit<Look, "from"> {
  const t = todayOf(entries, now, zone);
  const row = (e: Entry) => {
    const time = timeOf(e, zone);
    return { id: e.id, title: e.title, when: t.overdue.includes(e) ? "late" : time ? clock(time) : "any time", color: colorOf(e.id) };
  };
  const left = t.today.filter((e) => !isOver(e, now, zone));
  if (!left.length && !t.overdue.length) {
    const next = todayOf(entries, addDays(t.day, 1), zone).today;
    if (next.length) return { day: "Tomorrow", summary: `${next.length} planned`, items: next.slice(0, SHOWN).map(row) };
  }
  return {
    day: weekdayOf(t.day),
    summary: [left.length && `${left.length} left`, t.overdue.length && `${t.overdue.length} late`].filter(Boolean).join(", "),
    items: [...t.overdue.slice(0, 1), ...left, ...t.overdue.slice(1)].slice(0, SHOWN).map(row),
  };
}

/** What the home screen widget says, now and for as long as nothing changes but the time. */
export function widgetProps(entries: Entries, now: Date, zone: Zone, colorOf: ColorOf): NextUpProps {
  const today = zone.toLocal(now).date;
  const last = addDays(today, DAYS + 1);
  const open = new Map([...entries].filter(([, e]) => isActionable(e) && !isClosed(e) && (dayOf(e, zone) ?? "~") <= last));
  const mornings = Array.from({ length: DAYS }, (_, i) => Date.parse(zone.toIso(addDays(today, i + 1), "00:00")));
  const ends = [...open.values()].flatMap((e) => overAt(e, zone) ?? []);
  const until = mornings[DAYS - 1];
  const moments = [...new Set([...mornings, ...ends])].filter((ms) => ms > now.getTime() && ms <= until).sort((a, b) => a - b);
  return { looks: [now.getTime(), ...moments].map((from) => ({ from, ...lookAt(open, new Date(from), zone, colorOf) })) };
}
