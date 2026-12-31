import { zoneFor, type Entry } from "@pa/shared";
import { DEFAULT_PREFS } from "../data/storage";
import { setClock } from "../data/format";
import { planNotifications } from "./plan";

const zone = zoneFor("Asia/Dhaka");
const NOW = new Date("2026-12-30T05:00:00Z"); // 11:00 in Dhaka
let n = 0;
const make = (p: Partial<Entry>): Entry => ({ id: `e${++n}`, kind: "task", title: "t", status: p.kind && p.kind !== "task" ? undefined : "open", created_at: "", updated_at: "", ...p });
const at = (time: string, day = "2026-12-30") => `${day}T${time}:00+06:00`;
const plan = (entries: Entry[], more: object = {}) => planNotifications({ entries: new Map(entries.map((e) => [e.id, e])), settings: { tz: "Asia/Dhaka", brief_time: "", review_time: "" }, prefs: DEFAULT_PREFS, now: NOW, zone, projectOf: () => undefined, ...more });
const brief = (xs: ReturnType<typeof plan>) => xs.map((p) => [p.title, zone.toLocal(p.at).date.slice(5) + " " + zone.toLocal(p.at).time, p.channel, p.body]);
beforeEach(() => setClock("12"));

describe("planNotifications", () => {
  it("rings for reminders, before events, and before timed deadlines", () => {
    const r = plan([
      make({ title: "Bank", remind_at: at("16:00") }),
      make({ kind: "event", title: "Call", due_at: at("15:00") }),
      make({ title: "Deck", due_at: at("17:00") }),
      make({ title: "Reminded", due_at: at("18:00"), remind_at: at("12:00") }),
    ]);
    expect(brief(r)).toEqual([
      ["Reminded", "12-30 12:00", "reminders", "Due today, 6 pm"],
      ["Call", "12-30 14:50", "reminders", "Starts in 10 min, at 3 pm"],
      ["Bank", "12-30 16:00", "reminders", "Reminder"],
      ["Deck", "12-30 16:00", "reminders", "Due in an hour, at 5 pm"],
    ]);
  });
  it("urgent things ring like an alarm, unless that is switched off", () => {
    const e = make({ title: "Server", remind_at: at("16:00"), priority: "urgent" });
    expect(plan([e])[0].channel).toBe("alarms");
    expect(plan([e], { prefs: { ...DEFAULT_PREFS, alarms: false } })[0].channel).toBe("reminders");
  });
  it("a repeating item rings on each of its days, also after a missed one", () => {
    const water = make({ title: "Water", scheduled_for: "2026-12-28", remind_at: at("08:00", "2026-12-28"), attrs: { repeat: "daily" } });
    const r = plan([water]);
    expect(brief(r).map((x) => x[1])).toEqual(["12-31 08:00", "01-01 08:00", "01-02 08:00", "01-03 08:00", "01-04 08:00", "01-05 08:00"]);
    expect(r[0].turn).toBe("2026-12-31");
    expect(new Set(r.map((p) => p.id)).size).toBe(6);
    const standup = make({ kind: "event", title: "Standup", due_at: at("10:00", "2026-12-28"), attrs: { repeat: "weekly:mon" } });
    expect(brief(plan([standup])).map((x) => [x[1], x[3]])).toEqual([["01-04 09:50", "Starts in 10 min, at 10 am"], ["01-11 09:50", "Starts in 10 min, at 10 am"]]);
  });
  it("rings again for a turn that was put off, until the item moves on", () => {
    const water = make({ title: "Water", scheduled_for: "2026-12-30", remind_at: at("08:00"), attrs: { repeat: "weekly:wed", snooze: { until: at("12:00"), for: "2026-12-30" } } });
    expect(brief(plan([water])).map((x) => x[1])).toEqual(["12-30 12:00", "01-06 08:00", "01-13 08:00"]);
    const moved = { ...water, scheduled_for: "2027-01-06", remind_at: at("08:00", "2027-01-06") };
    expect(brief(plan([moved])).map((x) => x[1])).toEqual(["01-06 08:00", "01-13 08:00"]);
  });
  it("something due sooner than any warning rings when it is due", () => {
    expect(brief(plan([make({ title: "Send file", due_at: at("11:05") })]))).toEqual([["Send file", "12-30 11:05", "reminders", "Due now"]]);
  });
  it("stays quiet about what is finished, past, undated or has no time", () => {
    expect(plan([make({ remind_at: at("16:00"), status: "done" }), make({ remind_at: at("09:00") }), make({}), make({ due_at: at("23:59") }), make({ scheduled_for: "2026-12-30" }), make({ remind_at: at("16:00"), deleted_at: at("10:00") })])).toEqual([]);
  });
  it("plans the brief and the review for the coming days", () => {
    const entries = [make({ title: "Deck", scheduled_for: "2026-12-30" }), make({ kind: "event", title: "Partner meeting", due_at: at("11:00", "2026-12-31") }), make({ title: "x", scheduled_for: "2026-12-31" })];
    const r = plan(entries, { settings: { tz: "Asia/Dhaka", brief_time: "08:00", review_time: "21:00" }, prefs: { ...DEFAULT_PREFS, lead: 0 } }).filter((p) => p.channel === "rhythm");
    expect(brief(r).slice(0, 4)).toEqual([
      ["Evening review", "12-30 21:00", "rhythm", "1 still open. Two minutes to sort it."],
      ["Your day", "12-31 08:00", "rhythm", "2 things. First, Partner meeting at 11 am."],
      ["Evening review", "12-31 21:00", "rhythm", "A quick look back, and tomorrow is ready."],
      ["Your day", "01-01 08:00", "rhythm", "Nothing planned yet."],
    ]);
    const seen = plan(entries, { settings: { tz: "Asia/Dhaka", review_time: "21:00" }, prefs: { ...DEFAULT_PREFS, reviewSeen: "2026-12-30" } }).filter((p) => p.channel === "rhythm");
    expect(zone.toLocal(seen[0].at).date).toBe("2026-12-31");
  });
  it("the brief starts with what is still ahead when it rings", () => {
    const body = (...entries: Entry[]) => plan(entries, { settings: { tz: "Asia/Dhaka", brief_time: "13:00", review_time: "" }, prefs: { ...DEFAULT_PREFS, lead: 0 } }).find((p) => p.open === "brief")?.body;
    const breakfast = make({ kind: "event", title: "Breakfast with Rafi", due_at: at("12:30") });
    const bank = make({ title: "Call the bank", due_at: at("12:45") });
    expect(body(breakfast, bank, make({ kind: "event", title: "Call with Nadia", due_at: at("15:00") }))).toBe("2 things. Start with Call the bank.");
    expect(body(breakfast, make({ kind: "event", title: "Call with Nadia", due_at: at("15:00") }))).toBe("1 thing. First, Call with Nadia at 3 pm.");
    expect(body(breakfast)).toBe("Nothing else planned today.");
  });
  it("rings at the usual times for someone who never chose, and not at all once turned off", () => {
    const times = (settings: object) => new Set(plan([], { settings: { tz: "Asia/Dhaka", ...settings } }).map((p) => `${p.title} ${zone.toLocal(p.at).time}`));
    expect(times({})).toEqual(new Set(["Your day 08:00", "Evening review 21:00"]));
    expect(times({ brief_time: "", review_time: "19:30" })).toEqual(new Set(["Evening review 19:30"]));
  });
  it("keeps the same id for the same alarm, and a new one when it moves", () => {
    const e = make({ remind_at: at("16:00") });
    const [a, b, c] = [plan([e])[0].id, plan([{ ...e, title: "renamed" }])[0].id, plan([{ ...e, remind_at: at("17:00") }])[0].id];
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
    expect(plan([e])[0].id).toBe(a);
  });
});
it("the morning notification names what is in every brief", () => {
  const body = (entries: Entry[]) => plan(entries, { settings: { tz: "Asia/Dhaka", brief_time: "08:00", review_time: "" } })[0].body;
  const pinned = make({ title: "Pricing proposal", attrs: { brief: true } });
  expect(body([pinned])).toBe("Nothing planned yet. Still open: Pricing proposal.");
  expect(body([pinned, make({ title: "Connectors", attrs: { brief: true } }), make({ title: "Call", scheduled_for: "2026-12-31" })])).toBe("1 thing. Start with Call. Still open: Pricing proposal and Connectors.");
  expect(body([make({ title: "Today's", scheduled_for: "2026-12-31", attrs: { brief: true } })])).toBe("1 thing. Start with Today's.");
});
it("a timer rings when it ends, a daily check at each open time", () => {
  const eggs = make({ kind: "timer", title: "Eggs", status: undefined, attrs: { timer: { secs: 360, end: "2026-12-30T05:06:00.000Z" } } });
  expect(brief(plan([eggs]))).toEqual([["Eggs: time's up", "12-30 11:06", "alarms", "6:00"]]);
  expect(plan([{ ...eggs, attrs: { timer: { secs: 360, left: 100 } } }])).toEqual([]);
  const napa = make({ kind: "medicine", title: "Napa", status: undefined, attrs: { check: { slots: [{ name: "breakfast", at: "09:00" }, { name: "dinner", at: "20:00" }, { name: "any" }], marks: { "2026-12-30": [null, 1] } } } });
  expect(brief(plan([napa])).slice(0, 3)).toEqual([["Napa", "12-31 09:00", "reminders", "Breakfast"], ["Napa", "12-31 20:00", "reminders", "Dinner"], ["Napa", "01-01 09:00", "reminders", "Breakfast"]]);
});
it("rings for a timer whatever else is known about it, and one odd item doesn't silence the rest", () => {
  const timer = { secs: 360, end: "2026-12-30T05:06:00.000Z" };
  expect(brief(plan([make({ title: "Eggs", priority: "urgent", attrs: { timer } })])).map((x) => x[0])).toEqual(["Eggs: time's up"]);
  const call = make({ title: "Bank", remind_at: at("16:00") });
  expect(plan([make({ kind: "x", status: undefined, attrs: { check: { slots: [{ name: "a", at: "9am" }] } } }), make({ remind_at: at("16:30"), scheduled_for: "2026-12-30", attrs: { snooze: { until: "soon", for: "2026-12-30" } } }), call]).map((x) => x.title)).toEqual(["Bank"]);
});
