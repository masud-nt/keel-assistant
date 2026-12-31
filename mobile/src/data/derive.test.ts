import { zoneFor, type Entry, type Link } from "@pa/shared";
import { dayTicks, indexOf, insightsOf, isOver, mentionsOf, nextSlot, nextUp, projectCards, reviewOf, spread, statusLine, todayOf, weekLoad, monthOf, sortOf } from "./derive";

const zone = zoneFor("Asia/Dhaka");
const NOW = new Date("2026-12-30T05:00:00Z"); // Wednesday, 11:00 in Dhaka
const TODAY = "2026-12-30";
let n = 0;
const make = (p: Partial<Entry>): Entry => ({ id: `e${++n}`, kind: "task", title: "t", created_at: `2026-12-01T00:00:${String(n % 60).padStart(2, "0")}.000Z`, updated_at: "2026-12-01T00:00:00.000Z", ...(p.kind && p.kind !== "task" ? {} : { status: "open" as const }), ...p });
const at = (time: string, day = TODAY) => `${day}T${time}:00+06:00`;
const world = (entries: Entry[], links: Array<[Entry, Entry, string?]> = []) => ({
  entries: new Map(entries.map((e) => [e.id, e])),
  links: new Map(links.map(([a, b, relation = "part_of"], i): [string, Link] => [`l${i}`, { id: `l${i}`, from: a.id, to: b.id, relation }])),
});

describe("indexOf", () => {
  it("knows each item's project, photos and the project's colour", () => {
    const [a, b] = [make({ kind: "project", title: "A" }), make({ kind: "project", title: "B", attrs: { hue: 7 } })];
    const [t, img, gone] = [make({ title: "task" }), make({ kind: "image", title: "receipt" }), make({ title: "gone", deleted_at: at("09:00") })];
    const w = world([a, b, t, img, gone], [[t, b], [img, t, "attached_to"], [gone, b]]);
    const i = indexOf(w.entries, w.links);
    expect(i.projectOf(t.id)?.title).toBe("B");
    expect(i.photosOf(t.id).map((e) => e.title)).toEqual(["receipt"]);
    expect(i.membersOf(b.id).map((e) => e.title)).toEqual(["task"]);
    expect([i.hueOf(a.id), i.hueOf(b.id)]).toEqual([0, 7]);
    expect(indexOf(w.entries, w.links)).toBe(i);
  });
  it("a project keeps its colour when an older one is deleted", () => {
    const [a, b] = [make({ kind: "project", title: "A", deleted_at: at("09:00") }), make({ kind: "project", title: "B" })];
    const w = world([a, b]);
    expect(indexOf(w.entries, w.links).hueOf(b.id)).toBe(1);
  });
});

describe("today", () => {
  const call = make({ kind: "event", title: "Call", due_at: at("11:45") });
  const later = make({ title: "Later", due_at: at("17:00") });
  const urgent = make({ title: "Urgent", scheduled_for: TODAY, priority: "urgent" });
  const plain = make({ title: "Plain", scheduled_for: TODAY });
  const late = make({ title: "Late", scheduled_for: "2026-12-28" });

  it("suggests what is about to start, then what matters most", () => {
    expect(nextUp([call, later, urgent, plain], NOW, zone)?.title).toBe("Call");
    expect(nextUp([later, urgent, plain], NOW, zone)?.title).toBe("Urgent");
    expect(nextUp([later, plain], NOW, zone)?.title).toBe("Later");
    expect(nextUp([make({ kind: "event", title: "Over", due_at: at("09:00") }), plain], NOW, zone)?.title).toBe("Plain");
    expect(nextUp([], NOW, zone)).toBeUndefined();
  });
  it("says where the day stands in one line", () => {
    const say = (...entries: Entry[]) => statusLine(todayOf(world(entries).entries, NOW, zone), NOW, zone);
    expect(say(later, plain)).toBe("2 left today.");
    expect(say(later, late)).toBe("1 left today, 1 late.");
    expect(say(late)).toBe("Nothing planned today, 1 late.");
    expect(say()).toBe("Nothing planned today.");
    const done = make({ status: "done", attrs: { done_at: "2026-12-30T04:00:00.000Z" } });
    expect(say(done)).toBe("All done. 1 finished today.");
    expect(say(done, plain)).toBe("1 left today, 1 done.");
    // A meeting that is over isn't something left to do.
    expect(say(make({ kind: "event", title: "Over", due_at: at("09:00") }), plain)).toBe("1 left today.");
  });
  it("an event is over an hour after it started, a task never is", () => {
    const over = (p: Partial<Entry>) => isOver(make(p), NOW, zone);
    expect([over({ kind: "event", due_at: at("09:59") }), over({ kind: "event", due_at: at("10:30") }), over({ due_at: at("08:00") }), over({ kind: "event", scheduled_for: TODAY })]).toEqual([true, false, false, false]);
  });
  it("puts timed items on the day line", () => {
    const w = world([call, later, plain, late]);
    expect(dayTicks(todayOf(w.entries, NOW, zone), zone).map((t) => [t.title, t.minute, t.done])).toEqual([["Call", 705, false], ["Later", 1020, false]]);
  });
});

describe("weekLoad", () => {
  it("counts open items per day and carries late ones into today", () => {
    const w = world([make({ scheduled_for: TODAY }), make({ scheduled_for: "2026-12-20" }), make({ due_at: at("10:00", "2027-01-01") }), make({ scheduled_for: "2027-01-01", status: "done" })]);
    expect(weekLoad(w.entries, TODAY, 3, zone).map((d) => [d.day, d.items.length])).toEqual([["2026-12-30", 2], ["2026-12-31", 0], ["2027-01-01", 1]]);
  });
});

describe("spread", () => {
  it("gives open items the emptiest coming days, the most important first", () => {
    const busy = [1, 2, 3].map((i) => make({ title: `b${i}`, scheduled_for: "2026-12-31" }));
    const [low, urgent, dated, high] = [make({ title: "low", priority: "low", scheduled_for: TODAY }), make({ title: "urgent", priority: "urgent", scheduled_for: TODAY }), make({ title: "dated", due_at: at("23:59", "2026-12-31"), scheduled_for: TODAY }), make({ title: "high", priority: "high", scheduled_for: "2026-12-28" })];
    const w = world([...busy, low, urgent, dated, high]);
    const plan = spread([low, urgent, dated, high], w.entries, TODAY, zone);
    // Urgent can't wait. Something with a deadline never lands after it.
    expect(plan.get(urgent.id)).toBe("2026-12-31");
    expect(plan.get(dated.id)).toBe("2026-12-31");
    expect([plan.get(high.id), plan.get(low.id)]).toEqual(["2027-01-01", "2027-01-02"]);
  });
  it("brings back what is late on the first days that have room", () => {
    const busy = [1, 2, 3].map((i) => make({ title: `b${i}`, scheduled_for: "2026-12-31" }));
    const late = [1, 2, 3].map((i) => make({ title: `late${i}`, due_at: at("17:00"), scheduled_for: TODAY }));
    const plan = spread(late, world([...busy, ...late]).entries, TODAY, zone);
    expect(late.map((e) => plan.get(e.id))).toEqual(["2026-12-31", "2026-12-31", "2027-01-01"]);
  });
});

describe("mentionsOf", () => {
  it("finds everything that names someone, but not parts of other words", () => {
    const list = [make({ title: "Reply to Karim" }), make({ title: "Contract", body: "karim wants it signed" }), make({ title: "Karimganj trip" }), make({ title: "Files", attrs: { people: ["Karim"] } }), make({ kind: "person", title: "Karim" }), make({ title: "Gone Karim", deleted_at: at("09:00") })];
    expect(mentionsOf(world(list).entries, "Karim").map((e) => e.title)).toEqual(["Reply to Karim", "Contract", "Files"]);
  });
});

describe("projectCards", () => {
  it("shows the next step and who needs attention first", () => {
    const [calm, busy, quiet] = ["Calm", "Busy", "Quiet"].map((title) => make({ kind: "project", title }));
    const items = [
      make({ title: "soon", scheduled_for: "2027-01-02", updated_at: "2026-12-29T00:00:00.000Z" }),
      make({ title: "late one", scheduled_for: "2026-12-28", updated_at: "2026-12-29T00:00:00.000Z" }),
      make({ title: "someday", updated_at: "2026-12-10T00:00:00.000Z" }),
    ];
    const w = world([calm, busy, quiet, ...items], [[items[0], calm], [items[1], busy], [items[2], quiet]]);
    const cards = projectCards(w.entries, indexOf(w.entries, w.links), NOW, zone);
    expect(cards.map((c) => [c.project.title, c.next?.title, c.open, c.late, c.quietDays])).toEqual([["Busy", "late one", 1, 1, 1], ["Quiet", "someday", 1, 0, 20], ["Calm", "soon", 1, 0, 1]]);
  });
});

describe("insightsOf", () => {
  it("counts finished work, repeats included, per day and per project", () => {
    const [a, b] = [make({ kind: "project", title: "A" }), make({ kind: "project", title: "B" })];
    const onTime = make({ status: "done", due_at: at("17:00", "2026-12-29"), attrs: { done_at: "2026-12-29T05:00:00.000Z" } });
    const tooLate = make({ status: "done", due_at: at("17:00", "2026-12-20"), attrs: { done_at: "2026-12-29T05:00:00.000Z" } });
    const habit = make({ scheduled_for: "2026-12-31", attrs: { repeat: "daily", completions: ["2026-12-28T05:00:00.000Z", "2026-12-29T05:00:00.000Z", "2026-10-01T05:00:00.000Z"] } });
    const before = make({ status: "done", attrs: { done_at: "2026-11-20T05:00:00.000Z" } });
    const w = world([a, b, onTime, tooLate, habit, before], [[onTime, a], [tooLate, a], [habit, b]]);
    const r = insightsOf(w.entries, indexOf(w.entries, w.links), NOW, zone);
    expect(r).toMatchObject({ total: 4, before: 1, onTime: { hit: 1, of: 2 } });
    expect(r.days).toHaveLength(28);
    expect(r.days.filter((d) => d.count).map((d) => [d.day, d.count])).toEqual([["2026-12-28", 1], ["2026-12-29", 3]]);
    expect(r.shares.map((s) => [s.project?.title, s.count])).toEqual([["A", 2], ["B", 2]]);
  });
});

describe("nextSlot", () => {
  const times = ["09:00", "12:00", "21:00"];
  it("is the next of these times today", () => {
    expect(nextSlot(times, new Date("2026-12-09T04:00:00Z"), zone)).toEqual({ day: "2026-12-09", time: "12:00" });
  });
  it("is tomorrow's first one when today's have passed", () => {
    expect(nextSlot(times, new Date("2026-12-09T15:00:00Z"), zone)).toEqual({ day: "2026-12-10", time: "09:00" });
  });
});

describe("reviewOf", () => {
  const review = (time: string, day = TODAY, at?: string) => reviewOf(new Date(`${day}T${time}:00+06:00`), zone, at);
  it("starts an hour before the time someone chose, or in the evening", () => {
    expect(review("19:59", TODAY, "21:00")).toEqual({ day: TODAY, evening: false });
    expect(review("20:00", TODAY, "21:00")).toEqual({ day: TODAY, evening: true });
    expect(review("18:00")).toEqual({ day: TODAY, evening: true });
  });
  it("after midnight it is still about the day that has just ended", () => {
    expect(review("00:30", "2026-12-31", "21:00")).toEqual({ day: TODAY, evening: true });
    expect(review("04:00", "2026-12-31", "21:00")).toEqual({ day: "2026-12-31", evening: false });
  });
  it("someone who chose a time after midnight isn't in the evening all day", () => {
    expect(review("10:00", TODAY, "00:30")).toEqual({ day: TODAY, evening: false });
    expect(review("23:40", TODAY, "00:30")).toEqual({ day: TODAY, evening: true });
  });
});

describe("monthOf", () => {
  const e = (p: object) => ({ id: "x", kind: "task", title: "t", status: "open", created_at: "2026-12-01T00:00:00.000Z", updated_at: "2026-12-01T00:00:00.000Z", ...p }) as Entry;
  const zone = zoneFor("Asia/Dhaka");
  const month = (list: Entry[], m = "2026-12") => [...monthOf(new Map(list.map((x) => [x.id, x])), m, "2026-12-30", zone)].map(([d, xs]) => [d.slice(8), xs.map((x) => x.id).join()]).sort();
  it("has what is planned, what was finished, and every turn of what repeats", () => {
    expect(month([
      e({ id: "a", scheduled_for: "2026-12-31" }),
      e({ id: "b", status: "done", scheduled_for: "2026-12-20", attrs: { done_at: "2026-12-22T05:00:00.000Z" } }),
      e({ id: "c", kind: "event", status: undefined, due_at: "2026-12-28T10:00:00+06:00", attrs: { repeat: "daily" } }),
      e({ id: "d", kind: "habit", status: undefined, attrs: { check: { slots: [{ name: "" }], marks: { "2026-12-05": [1], "2026-12-06": [0] } } } }),
      e({ id: "gone", scheduled_for: "2026-12-31", deleted_at: "x" }),
    ])).toEqual([["05", "d"], ["22", "b"], ["28", "c"], ["30", "c"], ["31", "c,a"]]);
    expect(month([e({ id: "c", scheduled_for: "2026-12-30", attrs: { repeat: "weekly:wed" } })], "2027-01")).toEqual([["06", "c"], ["13", "c"], ["20", "c"], ["27", "c"]]);
  });
  it("tells sorts apart", () => expect([e({ kind: "event" }), e({ scheduled_for: "2026-12-30", remind_at: "2026-12-30T05:00:00Z" }), e({ remind_at: "2026-12-30T05:00:00Z" }), e({ attrs: { progress: { now: 0, goal: 8, unit: "" } } })].map(sortOf)).toEqual(["event", "task", "reminder", "habit"]));
});
