import { zoneFor, type Change } from "@pa/shared";
import { changeLine, clock, dayName, dayTitle, dueLabel, hoursAndMinutes, inWords, nextReason, repeatLabel, setClock } from "./format";

const zone = zoneFor("Asia/Dhaka");
const TODAY = "2026-12-30"; // Wednesday
beforeEach(() => setClock("12"));

describe("dates in words", () => {
  it("names days the way people do", () => {
    expect(["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-02", "2027-01-05", "2027-01-06", "2026-12-20", "2028-03-04"].map((d) => dayName(d, TODAY))).toEqual(["Yesterday", "Today", "Tomorrow", "Saturday", "Tuesday", "6 Jan", "20 Dec", "4 Mar 2028"]);
    expect([dayTitle("2026-12-30", TODAY), dayTitle("2027-01-06", TODAY)]).toEqual(["Today", "Wed 6 Jan"]);
  });
  it("shows the clock the way the phone does", () => {
    expect(["17:00", "09:30", "00:05", "12:00"].map(clock)).toEqual(["5 pm", "9:30 am", "12:05 am", "12 pm"]);
    setClock("24");
    expect(clock("17:00")).toBe("17:00");
  });
  it("says how far away something is", () => {
    const now = new Date("2026-12-30T05:00:00Z");
    const from = (min: number) => inWords(new Date(now.getTime() + min * 60_000).toISOString(), now);
    expect([from(0), from(1), from(45), from(90), from(180), from(-20), from(-133)]).toEqual(["now", "in 1 min", "in 45 min", "in 1 h 30", "in 3 h", "20 min ago", "2 h ago"]);
  });
  it("says why something is next", () => {
    const now = new Date("2026-12-30T13:00:00Z"); // 19:00 in Dhaka
    const why = (p: object) => nextReason({ id: "x", kind: "task", title: "x", created_at: "", updated_at: "", ...p }, now, zone);
    const due = (time: string) => ({ due_at: `2026-12-30T${time}:00+06:00` });
    expect(why(due("19:40"))).toEqual({ text: "Due in 40 min", hot: false });
    expect(why(due("19:10"))).toEqual({ text: "Due in 10 min", hot: true });
    expect(why(due("19:00"))).toEqual({ text: "Due now", hot: true });
    expect(why(due("17:00"))).toEqual({ text: "Was due 2 h ago", hot: true });
    expect(why({ ...due("19:40"), kind: "event" })).toEqual({ text: "Starts in 40 min", hot: false });
    expect(why({ ...due("18:50"), kind: "event" })).toEqual({ text: "Started 10 min ago", hot: true });
    expect(why({ ...due("22:00"), priority: "high" })).toEqual({ text: "Most important", hot: false });
    expect(why({ priority: "urgent" })).toEqual({ text: "Urgent", hot: true });
    expect(why({})).toEqual({ text: "Next", hot: false });
  });
  it("adds up minutes", () => {
    expect([0, 25, 60, 135].map(hoursAndMinutes)).toEqual(["0 min", "25 min", "1 h", "2 h 15 min"]);
  });
  it("labels an item with its day and time, and how late it is", () => {
    const e = (p: object) => ({ id: "x", kind: "task", title: "x", created_at: "", updated_at: "", ...p });
    expect(dueLabel(e({ due_at: "2026-12-30T17:00:00+06:00" }), TODAY, zone)).toEqual({ text: "5 pm", late: false });
    expect(dueLabel(e({ due_at: "2027-01-01T17:00:00+06:00" }), TODAY, zone)).toEqual({ text: "Friday, 5 pm", late: false });
    expect(dueLabel(e({ due_at: "2027-01-01T23:59:00+06:00" }), TODAY, zone)).toEqual({ text: "Friday", late: false });
    expect(dueLabel(e({ scheduled_for: "2026-12-28" }), TODAY, zone)).toEqual({ text: "2 days late", late: true });
    expect(dueLabel(e({ scheduled_for: "2026-12-30", due_at: "2027-01-05T18:00:00+06:00" }), TODAY, zone)).toEqual({ text: "due Tuesday", late: false });
    expect(dueLabel(e({ scheduled_for: TODAY }), TODAY, zone)).toBeUndefined();
    expect(dueLabel(e({}), TODAY, zone)).toBeUndefined();
  });
});

describe("changeLine", () => {
  const line = (c: Partial<Change>) => changeLine({ op: "created", title: "Deck", ...c } as Change, TODAY, zone);
  it("confirms the reminder that comes with something new", () => {
    const call = { id: "x", kind: "event", title: "Call", created_at: "", updated_at: "", due_at: "2026-12-31T16:00:00+06:00", remind_at: "2026-12-31T15:30:00+06:00" };
    const made = (p: object) => changeLine({ op: "created", title: "Call", kind: "event", entry_id: "x" }, TODAY, zone, { ...call, ...p }).detail;
    expect(made({})).toBe("Event · Tomorrow, 4 pm · reminder 3:30 pm");
    expect(made({ remind_at: "2026-12-30T21:00:00+06:00" })).toBe("Event · Tomorrow, 4 pm · reminder today, 9 pm");
    expect(made({ due_at: undefined })).toBe("Event · reminder tomorrow, 3:30 pm");
  });
  it("says so when a reminder or date wasn't clear, because nothing will ring", () => {
    expect(line({ kind: "task", unread: { remind: "when she lands" } }).detail).toBe("Task · no reminder, “when she lands” wasn't clear");
    expect(line({ kind: "task", unread: { due: "mid spring" } }).detail).toBe("Task · no date, “mid spring” wasn't clear");
    expect(line({ op: "updated", unread: { remind: "later" } }).detail).toBe("No reminder, “later” wasn't clear");
    expect(line({ op: "updated", after: { priority: "urgent" }, unread: { remind: "later" } }).detail).toBe("Priority urgent · no reminder, “later” wasn't clear");
  });
  it("describes a change in plain words", () => {
    expect(line({ kind: "task", project: "A", after: undefined })).toEqual({ mark: "add", title: "Deck", detail: "Task in A" });
    expect(line({ kind: "preference" })).toEqual({ mark: "add", title: "Deck", detail: "How you like things" });
    expect(line({ op: "completed" })).toMatchObject({ mark: "done", detail: "Done" });
    expect(line({ op: "completed", after: { scheduled_for: "2027-01-03" } })).toMatchObject({ detail: "Done, back on Sunday" });
    expect(line({ op: "rescheduled", after: { scheduled_for: "2026-12-31" } })).toMatchObject({ mark: "move", detail: "Moved to tomorrow" });
    expect(line({ op: "rescheduled", after: { due_at: "2027-01-01T17:00:00+06:00" } })).toMatchObject({ detail: "Now due Friday, 5 pm" });
    expect(line({ op: "rescheduled", kind: "event", after: { due_at: "2027-01-01T17:00:00+06:00" } })).toMatchObject({ detail: "Moved to Friday, 5 pm" });
    expect(line({ op: "rescheduled", after: { scheduled_for: null } })).toMatchObject({ detail: "Date removed" });
    expect(line({ op: "reminder_set", after: { remind_at: "2026-12-30T16:00:00+06:00" } })).toMatchObject({ mark: "remind", detail: "Reminder today, 4 pm" });
    expect(line({ op: "updated", after: { priority: "urgent", body: "x" } })).toMatchObject({ mark: "edit", detail: "Priority urgent, note added" });
    expect(line({ op: "updated", project: "B", links: [{ id: "l", from: "a", to: "b", relation: "part_of", was: "added" }] })).toMatchObject({ detail: "Now in B" });
    expect(line({ op: "deleted" })).toMatchObject({ mark: "remove", detail: "Deleted" });
    expect(line({ op: "dropped" })).toMatchObject({ detail: "Dropped" });
  });
});

it("names what repeats", () => {
  expect(["daily", "weekdays", "weekly:mon,thu", "monthly:2", "yearly", "yearly:03-10", "nonsense"].map(repeatLabel)).toEqual(["Every day", "Weekdays", "Every Mon, Thu", "Monthly on the 2nd", "Every year", "Every year", undefined]);
});

describe("the brief and settings in a receipt", () => {
  const line = (c: Partial<Change>, e?: object) => changeLine({ op: "updated", title: "Deck", ...c } as Change, TODAY, zone, e as never);
  it("says that an item is in every brief", () => {
    expect(line({ after: { attrs: { brief: true } } }).detail).toBe("In every morning brief");
    expect(line({ after: { attrs: { brief: null } } }).detail).toBe("No longer in the brief");
    expect(line({ op: "created", kind: "task" }, { id: "x", kind: "task", title: "Deck", attrs: { brief: true } }).detail).toBe("Task · in every morning brief");
  });
  it("says what a setting is now", () => {
    expect(line({ op: "setting", title: "Morning brief", settings: { before: { brief_time: "08:00" }, after: { brief_time: "09:00" } } })).toEqual({ mark: "edit", title: "Morning brief", detail: "Now at 9 am" });
    expect(line({ op: "setting", title: "Evening review", settings: { before: {}, after: { review_time: "" } } }).detail).toBe("Turned off");
  });
});
