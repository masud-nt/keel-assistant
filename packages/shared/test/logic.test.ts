import { describe, it, expect } from "vitest";
import { applySet, bucketise, canonicalRepeat, completionPatch, dayOf, isActionable, nextOccurrence, nextTurns, parseRepeat, rollForward, timeOf, zoneFor, type Entry } from "../src/index";

const zone = zoneFor("Asia/Dhaka");
let n = 0;
const entry = (p: Partial<Entry>): Entry => ({ id: `e${++n}`, kind: "task", title: "t", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", status: "open", ...p });

describe("dayOf and timeOf", () => {
  it("prefers the planned day over the deadline", () => {
    expect(dayOf(entry({ scheduled_for: "2026-12-09", due_at: "2026-12-20T18:00:00+06:00" }), zone)).toBe("2026-12-09");
    expect(dayOf(entry({ due_at: "2026-12-20T18:00:00+06:00" }), zone)).toBe("2026-12-20");
    expect(dayOf(entry({}), zone)).toBeUndefined();
  });
  it("an event is on the day it starts, even when an older plan says otherwise", () => {
    const e = entry({ kind: "event", status: undefined, scheduled_for: "2026-12-09", due_at: "2026-12-20T18:00:00+06:00" });
    expect([dayOf(e, zone), timeOf(e, zone)]).toEqual(["2026-12-20", "18:00"]);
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
  it("done before its deadline, it moves on to the next deadline instead of coming straight back", () => {
    const rent = entry({ scheduled_for: "2026-12-28", due_at: "2027-01-01T18:00:00+06:00", attrs: { repeat: "monthly:1" } });
    expect(completionPatch(rent, zone, now)).toMatchObject({ scheduled_for: "2027-02-01", due_at: "2027-02-01T18:00:00+06:00" });
    const report = entry({ scheduled_for: "2026-12-28", due_at: "2026-12-31T18:00:00+06:00", attrs: { repeat: "weekly:thu" } });
    expect(completionPatch(report, zone, now)).toMatchObject({ scheduled_for: "2027-01-07", due_at: "2027-01-07T18:00:00+06:00" });
  });
  it("keeps the days between plan and deadline when the plan is what repeats", () => {
    const e = entry({ scheduled_for: "2026-12-28", due_at: "2026-12-29T18:00:00+06:00", attrs: { repeat: "weekly:mon" } });
    expect(completionPatch(e, zone, now)).toMatchObject({ scheduled_for: "2027-01-04", due_at: "2027-01-05T18:00:00+06:00" });
  });
  it("a yearly item keeps its date, done early or late", () => {
    const yearly = (day: string, repeat = "yearly") => completionPatch(entry({ scheduled_for: day, attrs: { repeat } }), zone, now).scheduled_for;
    expect([yearly("2026-12-25"), yearly("2026-12-28"), yearly("2027-01-05"), yearly("2024-12-25")]).toEqual(["2027-12-25", "2027-12-28", "2028-01-05", "2027-12-25"]);
    // The 29th of February waits for the next leap year without forgetting which day it is.
    expect(["2027-02-28", "2028-02-29", "2029-02-28"]).toEqual([nextOccurrence("yearly:02-29", "2026-12-28"), nextOccurrence("yearly:02-29", "2027-02-28"), nextOccurrence("yearly:02-29", "2028-02-29")]);
  });
  it("a repeating item with no day gets one", () => {
    const e = entry({ attrs: { repeat: "daily" } });
    expect(completionPatch(e, zone, now).scheduled_for).toBe("2026-12-29");
  });
});

describe("the turns of something that repeats", () => {
  const now = new Date("2026-12-30T05:00:00Z"); // Wednesday, 11:00
  const days = (e: Entry, until: string, least = 0) => nextTurns(e, zone, now, until, least).map((x) => [x.scheduled_for, x.remind_at?.slice(0, 16)]);
  const water = { title: "Water the plants", attrs: { repeat: "daily" } };

  it("lists its own day and the ones after it", () => {
    const e = entry({ ...water, scheduled_for: "2026-12-30", remind_at: "2026-12-30T08:00:00+06:00" });
    expect(days(e, "2027-01-01")).toEqual([["2026-12-30", "2026-12-30T08:00"], ["2026-12-31", "2026-12-31T08:00"], ["2027-01-01", "2027-01-01T08:00"]]);
  });
  it("goes on from today when turns were missed", () => {
    const e = entry({ ...water, scheduled_for: "2026-12-27", remind_at: "2026-12-27T08:00:00+06:00" });
    expect(days(e, "2026-12-31")).toEqual([["2026-12-30", "2026-12-30T08:00"], ["2026-12-31", "2026-12-31T08:00"]]);
  });
  it("gives at least as many as asked, however far apart they are", () => {
    const rent = entry({ scheduled_for: "2027-01-01", due_at: "2027-01-01T17:00:00+06:00", attrs: { repeat: "monthly:1" } });
    expect(nextTurns(rent, zone, now, "2026-12-31", 2).map((x) => x.due_at)).toEqual(["2027-01-01T17:00:00+06:00", "2027-02-01T17:00:00+06:00"]);
  });
  it("a turn that was moved keeps its own day, the next ones follow the rule", () => {
    const e = entry({ scheduled_for: "2026-12-31", attrs: { repeat: "weekly:mon" } });
    expect(nextTurns(e, zone, now, "2027-01-11", 0).map((x) => x.scheduled_for)).toEqual(["2026-12-31", "2027-01-04", "2027-01-11"]);
  });
  it("something that doesn't repeat has one", () => {
    const e = entry({ scheduled_for: "2026-12-27" });
    expect(nextTurns(e, zone, now, "2027-01-11", 3)).toEqual([e]);
  });

  it("an event moves on by itself once its day is over", () => {
    const standup = entry({ kind: "event", status: undefined, due_at: "2026-12-28T10:00:00+06:00", remind_at: "2026-12-28T09:45:00+06:00", attrs: { repeat: "weekly:mon" } });
    const patch = rollForward(standup, zone, now)!;
    expect(patch).toEqual({ due_at: "2027-01-04T10:00:00+06:00", remind_at: "2027-01-04T09:45:00+06:00" });
    expect(rollForward(applySet(standup, standup.id, patch, "x"), zone, now)).toBeUndefined();
    const today = entry({ kind: "event", status: undefined, due_at: "2026-12-30T10:00:00+06:00", attrs: { repeat: "daily" } });
    expect(rollForward(today, zone, now)).toBeUndefined();
    expect(rollForward({ ...standup, attrs: {} }, zone, now)).toBeUndefined();
    expect(rollForward({ ...standup, kind: "task", status: "open" }, zone, now)).toBeUndefined();
    expect(rollForward({ ...standup, deleted_at: "x" }, zone, now)).toBeUndefined();
  });
});
