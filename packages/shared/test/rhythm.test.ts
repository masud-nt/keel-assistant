import { describe, it, expect } from "vitest";
import { applySet, buildContext, parseWhen, resolveActions, summarise, undoOps, type Action, type Entry, type Settings } from "../src/index";
import { NOW, entry, zone } from "./helpers";

const settings: Settings = { tz: "Asia/Dhaka", brief_time: "08:00" };
const run = (actions: Action[], entries: Entry[] = []) => {
  let n = 0;
  const r = resolveActions(actions, { entries, links: [], zone, now: NOW, newId: () => `new${++n}`, cause: "m", settings });
  const all = new Map(entries.map((e) => [e.id, e]));
  for (const op of r.ops) if (op.t === "entry") all.set(op.id, applySet(all.get(op.id), op.id, op.set, op.at));
  return { ...r, by: (title: string) => [...all.values()].find((e) => e.title === title)! };
};

describe("before a day", () => {
  const day = (s: string) => parseWhen(s, "2026-12-30 11:00")?.date;
  it("means the day before it, because the day itself is too late", () => {
    expect([day("before 4 jan"), day("before friday"), day("before the 12th"), day("sometime before next monday")]).toEqual(["2027-01-03", "2026-12-31", "2027-01-11", "2027-01-03"]);
  });
  it("is never in the past", () => expect(day("before tomorrow")).toBe("2026-12-30"));
  it("leaves by, clock times and the end of something alone", () => {
    expect([day("by 4 jan"), day("before the end of the month")]).toEqual(["2027-01-04", "2026-12-31"]);
    expect(parseWhen("friday before 5pm", "2026-12-30 11:00")).toEqual({ date: "2027-01-01", time: "17:00" });
    expect(parseWhen("before noon", "2026-12-30 11:00")).toEqual({ date: "2026-12-30", time: "12:00" });
  });
});

describe("items in every brief", () => {
  it("are pinned when asked for in any of these ways", () => {
    const t = entry({ title: "Proposal" });
    for (const a of [{ brief: true }, { remind: "daily at briefing time" }, { remind: "every morning brief" }, { remind: "at briefing time", repeat: "daily" }, { remind: "in the brief" }]) {
      const w = run([{ do: "edit", id: t.id, ...a } as Action], [t]);
      expect(w.by("Proposal").attrs, JSON.stringify(a)).toEqual({ brief: true });
      expect(w.by("Proposal").remind_at).toBeUndefined();
      expect(w.changes[0].unread).toBeUndefined();
    }
    expect(run([{ do: "add", kind: "task", title: "Connectors", brief: true }]).by("Connectors").attrs).toEqual({ brief: true });
  });
  it("ring once at that time when a day is named", () => {
    expect(run([{ do: "add", kind: "task", title: "Call", remind: "tomorrow at briefing time" }]).by("Call").remind_at).toBe("2026-12-31T08:00:00+06:00");
  });
  it("can be let go again", () => {
    const t = entry({ title: "Proposal", attrs: { brief: true } });
    expect(run([{ do: "edit", id: t.id, brief: false }], [t]).by("Proposal").attrs).toEqual({});
  });
  it("reach the assistant, ahead of other undated work", () => {
    const old = entry({ title: "Pinned", attrs: { brief: true }, updated_at: "2026-01-01T00:00:00.000Z" });
    const c = buildContext({ mode: "brief", text: "", entries: [...Array.from({ length: 12 }, (_, i) => entry({ title: `t${i}` })), old], links: [], turns: [], zone, now: NOW, settings });
    expect(c.items[0]).toMatchObject({ title: "Pinned", brief: true });
    expect(c.rhythm).toEqual({ brief: "08:00", review: "21:00" });
  });
});

describe("settings by chat", () => {
  const set = (a: { brief?: string; review?: string }) => run([{ do: "settings", ...a }]);
  it("change the time, understood the way people say it", () => {
    for (const [said, time] of [["9", "09:00"], ["at 9:30", "09:30"], ["7am", "07:00"], ["09:00", "09:00"]]) expect(set({ brief: said }).ops, said).toMatchObject([{ t: "settings", set: { brief_time: time } }]);
    for (const [said, time] of [["8", "20:00"], ["10:30", "22:30"], ["20:00", "20:00"], ["8 pm", "20:00"]]) expect(set({ review: said }).ops, said).toMatchObject([{ t: "settings", set: { review_time: time } }]);
  });
  it("can turn one off", () => expect(set({ review: "off" }).ops).toMatchObject([{ set: { review_time: "" } }]));
  it("say what changed, and can be undone", () => {
    const { changes } = set({ brief: "9:00" });
    expect(changes).toEqual([{ op: "setting", title: "Morning brief", settings: { before: { brief_time: "08:00" }, after: { brief_time: "09:00" } } }]);
    expect(summarise(changes)).toBe("Changed a setting");
    expect(undoOps(changes, { entries: [], links: [] }, "2026-12-30T06:00:00.000Z")).toEqual([{ t: "settings", set: { brief_time: "08:00" }, at: "2026-12-30T06:00:00.000Z" }]);
  });
  it("change nothing when it isn't clear or already so", () => {
    expect(set({ brief: "earlier" }).ops).toEqual([]);
    expect(set({ brief: "8" }).changes).toEqual([]);
  });
});
