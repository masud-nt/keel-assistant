import { zoneFor, type Entry } from "@pa/shared";
import { setClock } from "../data/format";
import type { NextUpProps } from "./NextUp";
import { widgetProps } from "./props";

const zone = zoneFor("Asia/Dhaka");
const now = new Date("2026-12-30T05:00:00Z"); // Wednesday, 11:00 in Dhaka
const at = (local: string) => new Date(`${local}:00+06:00`);
const make = (id: string, p: Partial<Entry>): Entry => ({ id, kind: "task", title: id, status: "open", created_at: "", updated_at: "", ...p });
const props = (list: Entry[], when = now) => widgetProps(new Map(list.map((e) => [e.id, e])), when, zone, () => "#123456");
/** The widget picks the same way, but can't import anything. */
const lookNow = (p: NextUpProps, when: Date) => p.looks.filter((l) => l.from <= when.getTime()).pop()!;
const rows = (look: { items: Array<{ id: string; when: string }> }) => look.items.map((i) => [i.id, i.when]);
beforeAll(() => setClock("12"));

const list = [
  make("deck", { due_at: "2026-12-30T17:00:00+06:00" }),
  make("over", { kind: "event", status: undefined, due_at: "2026-12-30T09:00:00+06:00" }),
  make("late", { scheduled_for: "2026-12-28" }),
  make("call", { kind: "event", status: undefined, due_at: "2026-12-30T15:00:00+06:00" }),
  make("plain", { scheduled_for: "2026-12-30" }),
  make("old", { scheduled_for: "2026-12-29", status: "done" }),
];

it("shows what is next, with late things first and past meetings left out", () => {
  const look = lookNow(props(list), now);
  expect([look.day, look.summary]).toEqual(["Wednesday", "3 left, 1 late"]);
  expect(rows(look)).toEqual([["late", "late"], ["call", "3 pm"], ["deck", "5 pm"], ["plain", "any time"]]);
  expect(look.items[0].color).toBe("#123456");
});

it("goes on by itself while nobody opens the app", () => {
  const p = props([...list, make("lease", { due_at: "2026-12-31T10:00:00+06:00" })]);
  expect(rows(lookNow(p, at("2026-12-30T18:00"))).map(([id]) => id)).not.toContain("call");
  const morning = lookNow(p, at("2026-12-31T07:00"));
  expect([morning.day, morning.summary]).toEqual(["Thursday", "1 left, 3 late"]);
  expect(rows(morning).slice(0, 2)).toEqual([["late", "late"], ["lease", "10 am"]]);
  expect(lookNow(p, at("2027-01-04T09:00")).day).toBe("Monday");
  expect(p.looks.length).toBeLessThan(16);
});

it("looks ahead once today is done", () => {
  const p = props([make("call", { kind: "event", status: undefined, due_at: "2026-12-31T15:00:00+06:00" }), make("plain", { scheduled_for: "2026-12-31" })]);
  const look = lookNow(p, now);
  expect([look.day, look.summary]).toEqual(["Tomorrow", "2 planned"]);
  expect(rows(look)).toEqual([["call", "3 pm"], ["plain", "any time"]]);
  expect(lookNow(p, at("2026-12-31T00:30")).day).toBe("Thursday");
  expect(lookNow(props([]), now)).toMatchObject({ day: "Wednesday", summary: "", items: [] });
});
