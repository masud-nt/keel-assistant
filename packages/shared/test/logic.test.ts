import { describe, it, expect } from "vitest";
import { bucketise, canonicalRepeat, completionPatch, dayOf, isActionable, nextOccurrence, parseRepeat, timeOf, zoneFor, type Entry } from "../src/index";

const zone = zoneFor("Asia/Dhaka");
let n = 0;
const entry = (p: Partial<Entry>): Entry => ({ id: `e${++n}`, kind: "task", title: "t", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", status: "open", ...p });

describe("dayOf and timeOf", () => {
  it("prefers the planned day over the deadline", () => {
    expect(dayOf(entry({ scheduled_for: "2026-12-09", due_at: "2026-12-20T18:00:00+06:00" }), zone)).toBe("2026-12-09");
    expect(dayOf(entry({ due_at: "2026-12-20T18:00:00+06:00" }), zone)).toBe("2026-12-20");
    expect(dayOf(entry({}), zone)).toBeUndefined();
  });
  it("treats 23:59 as 'no time given'", () => {
    expect(timeOf(entry({ due_at: "2026-12-20T23:59:00+06:00" }), zone)).toBeUndefined();
    expect(timeOf(entry({ due_at: "2026-12-20T18:00:00+06:00" }), zone)).toBe("18:00");
  });
});

describe("days that come from a reminder or a separate deadline", () => {
  it("an item with only a reminder belongs to the day of the reminder", () => {
    const e = entry({ remind_at: "2026-12-11T10:00:00+06:00" });
    expect(dayOf(e, zone)).toBe("2026-12-11");
    expect(timeOf(e, zone)).toBe("10:00");
  });
  it("does not show the deadline's time on an earlier planned day", () => {
    expect(timeOf(entry({ scheduled_for: "2026-12-09", due_at: "2026-12-20T18:00:00+06:00" }), zone)).toBeUndefined();
  });
});

describe("bucketise", () => {
  const today = "2026-12-10";
  it("sorts open items into overdue, today, upcoming, someday and waiting", () => {
    const late = entry({ title: "late", scheduled_for: "2026-12-08" });
    const now = entry({ title: "now", due_at: "2026-12-10T09:00:00+06:00" });
    const later = entry({ title: "later", scheduled_for: "2026-12-12" });
    const some = entry({ title: "some" });
    const wait = entry({ title: "wait", status: "waiting" });
    const b = bucketise([late, now, later, some, wait], today, zone);
    expect(b.overdue.map((e) => e.title)).toEqual(["late"]);
    expect(b.today.map((e) => e.title)).toEqual(["now"]);
    expect(b.upcoming.map((e) => e.title)).toEqual(["later"]);
    expect(b.someday.map((e) => e.title)).toEqual(["some"]);
    expect(b.waiting.map((e) => e.title)).toEqual(["wait"]);
  });
  it("an item planned for today stays in today even when its deadline has passed", () => {
    const e = entry({ scheduled_for: today, due_at: "2026-12-08T18:00:00+06:00" });
    const b = bucketise([e], today, zone);
    expect(b.today).toHaveLength(1);
    expect(b.overdue).toHaveLength(0);
  });
  it("ignores memories that are not actionable, deleted items and finished ones", () => {
    const b = bucketise(
      [entry({ kind: "idea", status: undefined }), entry({ kind: "project" }), entry({ status: "done" }), entry({ status: "dropped" }), entry({ deleted_at: "2026-12-09T00:00:00Z" })],
      today,
      zone,
    );
    expect([...b.overdue, ...b.today, ...b.upcoming, ...b.someday, ...b.waiting]).toEqual([]);
  });
  it("a past event is not overdue: it simply happened", () => {
    const b = bucketise([entry({ kind: "event", status: undefined, due_at: "2026-12-08T10:00:00+06:00" })], today, zone);
    expect(b.overdue).toEqual([]);
  });
  it("puts timed items first in time order, then by priority", () => {
    const a = entry({ title: "low", scheduled_for: today, priority: "low" });
    const b1 = entry({ title: "urgent", scheduled_for: today, priority: "urgent" });
    const c = entry({ title: "15:00", due_at: "2026-12-10T15:00:00+06:00" });
    const d = entry({ title: "09:00", due_at: "2026-12-10T09:00:00+06:00" });
    expect(bucketise([a, b1, c, d], today, zone).today.map((e) => e.title)).toEqual(["09:00", "15:00", "urgent", "low"]);
  });
  it("lists items finished today, by the recorded time", () => {
    const e = entry({ status: "done", attrs: { done_at: "2026-12-10T05:00:00Z" } });
    const old = entry({ status: "done", attrs: { done_at: "2026-12-08T05:00:00Z" } });
    expect(bucketise([e, old], today, zone).done).toEqual([e]);
  });
});

describe("repeats", () => {
  it("parses the forms the assistant writes and rejects the rest", () => {
    expect(parseRepeat("daily")).toEqual({ every: "day" });
    expect(parseRepeat("weekdays")).toEqual({ every: "week", days: [1, 2, 3, 4, 5] });
    expect(parseRepeat("weekly:mon,thu")).toEqual({ every: "week", days: [1, 4] });
    expect(parseRepeat("monthly:15")).toEqual({ every: "month", dom: 15 });
    expect(parseRepeat("yearly")).toEqual({ every: "year" });
    expect(parseRepeat("sometimes")).toBeNull();
    expect(parseRepeat("weekly:someday")).toBeNull();
  });
  it("finds the next day strictly after the given one", () => {
    expect(nextOccurrence("daily", "2026-12-31")).toBe("2027-01-01");
    expect(nextOccurrence("weekly:mon", "2026-12-28")).toBe("2027-01-04");
    expect(nextOccurrence("weekdays", "2027-01-01")).toBe("2027-01-04");
    expect(nextOccurrence("monthly:31", "2027-01-31")).toBe("2027-02-28");
    expect(nextOccurrence("yearly", "2026-12-30")).toBe("2027-12-30");
  });
  it("plain weekly keeps the weekday it started on", () => {
    expect(nextOccurrence("weekly", "2026-12-30")).toBe("2027-01-06");
  });
});

describe("canonicalRepeat", () => {
  it("pins the weekday or date, so moving one occurrence doesn't move the series", () => {
    expect(canonicalRepeat("weekly", "2026-12-28")).toBe("weekly:mon");
    expect(canonicalRepeat("monthly", "2027-01-31")).toBe("monthly:31");
    expect(canonicalRepeat("daily", "2026-12-28")).toBe("daily");
    expect(canonicalRepeat("Weekly:Thu,Mon", "2026-12-28")).toBe("weekly:mon,thu");
    expect(canonicalRepeat("whenever", "2026-12-28")).toBeUndefined();
  });
});

describe("isActionable", () => {
  it("ideas, notes and people only count once they have a day", () => {
    expect(isActionable(entry({ kind: "idea", status: "open" }))).toBe(false);
    expect(isActionable(entry({ kind: "idea", scheduled_for: "2026-12-10" }))).toBe(true);
    expect(isActionable(entry({ kind: "person", status: undefined }))).toBe(false);
  });
  it("an invented kind counts when it is open or dated", () => {
    expect(isActionable(entry({ kind: "invoice", status: "open" }))).toBe(true);
    expect(isActionable(entry({ kind: "invoice", status: undefined }))).toBe(false);
    expect(isActionable(entry({ kind: "invoice", status: undefined, due_at: "2026-12-10T18:00:00+06:00" }))).toBe(true);
  });
  it("a task with no status is open", () => {
    expect(isActionable(entry({ status: undefined }))).toBe(true);
  });
});

describe("completionPatch", () => {
  const now = new Date("2026-12-28T05:00:00Z");
  it("marks a one-off item done and records when", () => {
    expect(completionPatch(entry({ attrs: { a: 1 } }), zone, now)).toEqual({ status: "done", attrs: { a: 1, done_at: now.toISOString() } });
  });
  it("rolls a repeating item forward instead of finishing it", () => {
    const e = entry({ due_at: "2026-12-28T10:00:00+06:00", remind_at: "2026-12-28T09:30:00+06:00", attrs: { repeat: "weekly:mon" } });
    expect(completionPatch(e, zone, now)).toEqual({
      due_at: "2027-01-04T10:00:00+06:00",
      remind_at: "2027-01-04T09:30:00+06:00",
      attrs: { repeat: "weekly:mon", completions: [now.toISOString()] },
    });
  });
  it("skips missed occurrences so the next one is in the future", () => {
    const e = entry({ scheduled_for: "2026-12-01", attrs: { repeat: "daily" } });
    expect(completionPatch(e, zone, now).scheduled_for).toBe("2026-12-29");
  });
  it("completing early moves on from the planned day, not from today", () => {
    const e = entry({ scheduled_for: "2026-12-30", attrs: { repeat: "daily" } });
    expect(completionPatch(e, zone, now).scheduled_for).toBe("2026-12-31");
  });
  it("a late monthly item keeps its date", () => {
    const e = entry({ scheduled_for: "2026-12-15", attrs: { repeat: "monthly" } });
    expect(completionPatch(e, zone, now).scheduled_for).toBe("2027-01-15");
  });
  it("a repeating item with no day gets one", () => {
    const e = entry({ attrs: { repeat: "daily" } });
    expect(completionPatch(e, zone, now).scheduled_for).toBe("2026-12-29");
  });
});
