import { zoneFor } from "@pa/shared";
import type { Api } from "../api/client";
import { createCore } from "../core/core";
import { memoryStorage } from "../data/storage";
import { captured, difference, outdated, respond } from "./respond";
import type { Planned } from "./plan";

const AT = "2026-12-30T05:00:00.000Z"; // 11:00 in Dhaka
function setup() {
  let n = 0;
  let passed = 0;
  const storage = memoryStorage();
  storage.write({ settings: { tz: "Asia/Dhaka" } });
  const chat = jest.fn(async (_req: { text: string }, on: (e: unknown) => void) => {
    on({ e: "text", d: "Saved." });
    on({ e: "done", model: "m" });
  });
  const core = createCore({ storage, api: () => ({ chat, sync: async () => Promise.reject(new Error("offline")) }) as unknown as Api, newId: () => `n${++n}`, read: async () => new ArrayBuffer(0), now: () => new Date(Date.parse(AT) + passed) });
  return { core, chat, later: () => (passed += 60_000), get: (id: string) => core.data.get().entries.get(id)! };
}

describe("respond", () => {
  it("finishes, puts off or moves an item from the notification", async () => {
    const { core, get } = setup();
    const id = core.edits.add({ kind: "task", title: "Pay rent", due: "2026-12-30T12:00:00+06:00", remind: "2026-12-30T11:00:00+06:00" })!;
    await respond(core, { action: "snooze", entryId: id });
    expect(Date.parse(get(id).remind_at!)).toBe(Date.parse(AT) + 3_600_000);
    await respond(core, { action: "tomorrow", entryId: id });
    const zone = zoneFor("Asia/Dhaka");
    expect([get(id).due_at, get(id).remind_at].map((x) => zone.toLocal(x!).date)).toEqual(["2026-12-31", "2026-12-31"]);
    expect(await respond(core, { action: "done", entryId: id })).toBeUndefined();
    expect(get(id).status).toBe("done");
  });
  it("tomorrow means tomorrow at the same hour, however late the item already was", async () => {
    const { core, get } = setup();
    const id = core.edits.add({ kind: "task", title: "Call the bank", day: "2026-12-27", remind: "2026-12-30T10:30:00+06:00" })!;
    await respond(core, { action: "tomorrow", entryId: id });
    expect(get(id)).toMatchObject({ scheduled_for: "2026-12-31", remind_at: "2026-12-31T10:30:00+06:00" });
  });
  it("putting off a repeating item leaves its hour alone", async () => {
    const { core, get } = setup();
    const id = core.edits.add({ kind: "task", title: "Take the pill", day: "2026-12-30", remind: "2026-12-30T11:00:00+06:00" })!;
    core.edits.set(id, { attrs: { repeat: "daily" } });
    await respond(core, { action: "snooze", entryId: id, turn: "2026-12-30" });
    expect(get(id).remind_at).toBe("2026-12-30T11:00:00+06:00");
    expect(get(id).attrs?.snooze).toEqual({ until: "2026-12-30T12:00:00+06:00", for: "2026-12-30" });
    await respond(core, { action: "done", entryId: id, turn: "2026-12-30" });
    expect(get(id)).toMatchObject({ scheduled_for: "2026-12-31", remind_at: "2026-12-31T11:00:00+06:00" });
  });
  it("a notification of a turn that is already done changes nothing", async () => {
    const { core, get } = setup();
    const id = core.edits.add({ kind: "task", title: "Water plants", day: "2026-12-30" })!;
    core.edits.set(id, { attrs: { repeat: "daily" } });
    core.edits.done([id]);
    const before = get(id);
    for (const action of ["done", "snooze", "tomorrow"]) await respond(core, { action, entryId: id, turn: "2026-12-30" });
    expect(get(id)).toEqual(before);
  });
  it("one that was never ticked can still be done from a later turn's notification", async () => {
    const { core, get } = setup();
    const id = core.edits.add({ kind: "task", title: "Water plants", day: "2026-12-28" })!;
    core.edits.set(id, { attrs: { repeat: "daily" } });
    await respond(core, { action: "done", entryId: id, turn: "2026-12-30" });
    expect(get(id).scheduled_for).toBe("2026-12-31");
  });
  it("does nothing twice", async () => {
    const { core, get } = setup();
    const id = core.edits.add({ kind: "task", title: "Water plants", day: "2026-12-30" })!;
    core.edits.set(id, { attrs: { repeat: "daily" } });
    await respond(core, { action: "done", entryId: id, key: "a" });
    await respond(core, { action: "done", entryId: id, key: "a" });
    expect(get(id).scheduled_for).toBe("2026-12-31");
  });
  it("sends what was typed into the quick capture", async () => {
    const { core, chat } = setup();
    await respond(core, { action: "capture", text: "  call the bank tomorrow " });
    expect(chat.mock.calls[0][0].text).toBe("call the bank tomorrow");
  });
  it("says what came of it, or that it is kept until the assistant can be reached", async () => {
    const { core, chat, later } = setup();
    await respond(core, { action: "capture", text: "call the bank tomorrow" });
    expect(captured(core)).toBe("Saved.");
    later();
    chat.mockRejectedValueOnce(new Error("offline"));
    await respond(core, { action: "capture", text: "buy milk" });
    expect(captured(core)).toBe("Noted. Keel sorts it as soon as it can.");
  });
  it("says what was saved when the answer has no words", async () => {
    const { core, chat } = setup();
    chat.mockImplementationOnce(async (_req, on) => {
      on({ e: "action", action: { do: "add", kind: "task", title: "Buy printer paper" } });
      on({ e: "done", model: "m" });
    });
    await respond(core, { action: "capture", text: "printer paper" });
    expect(captured(core)).toBe("Saved: Buy printer paper");
  });
  it("a plain tap opens the right page", async () => {
    const { core } = setup();
    const tap = (p: object) => respond(core, { action: "open", ...p });
    expect([await tap({ entryId: "x" }), await tap({ open: "brief" }), await tap({ open: "review" }), await tap({ open: "capture" })]).toEqual(["/item/x", "/?brief=1", "/review", "/assistant?compose=1"]);
  });
  it("the quick capture stays, so it can be tapped again and again", async () => {
    const { core, later } = setup();
    const tap = () => respond(core, { action: "open", open: "capture", key: "capture|tap" });
    expect(await tap()).toBe("/assistant?compose=1");
    // Android reporting the same tap twice.
    expect(await tap()).toBeUndefined();
    later();
    expect(await tap()).toBe("/assistant?compose=1");
  });
});

it("finds the notifications on screen that no longer say anything", () => {
  const { core } = setup();
  const add = (title: string, day = "2026-12-30") => core.edits.add({ kind: "task", title, day })!;
  const [open, late, done, gone, moved] = [add("open"), add("late", "2026-12-28"), add("done"), add("gone"), add("moved")];
  core.edits.done([done]);
  core.edits.remove([gone]);
  core.edits.move([moved], "2027-01-02");
  const shown = [open, late, done, gone, moved].map((entryId) => ({ id: `n:${entryId}`, entryId, turn: "2026-12-30" }));
  expect(outdated([...shown, { id: "capture" }, { id: "brief:x" }], core.data.get().entries, zoneFor("Asia/Dhaka"))).toEqual([done, gone, moved].map((id) => `n:${id}`));
});
it("only touches notifications that changed", () => {
  const planned = ["a:1", "b:2"].map((id) => ({ id }) as Planned);
  expect(difference(planned, ["a:1", "b:1", "c:9", "capture", "focus"])).toEqual({ add: [planned[1]], cancel: ["b:1", "c:9"] });
});
it("doesn't believe what was scheduled before a start, since Android drops alarms when it force-stops an app", () => {
  const planned = ["a:1", "b:2"].map((id) => ({ id }) as Planned);
  expect(difference(planned, ["a:1", "c:9", "capture"], true)).toEqual({ add: planned, cancel: ["c:9"] });
});
it("done on a dose ticks off the one that rang, also after midnight", async () => {
  const { core, get } = setup();
  core.edits.act([{ do: "add", kind: "medicine", title: "Napa", check: ["breakfast 9:00", "dinner 20:00"] }]);
  const id = [...core.data.get().entries.values()].find((e) => e.title === "Napa")!.id;
  await respond(core, { action: "done", entryId: id, slot: { day: "2026-12-29", i: 1 } });
  expect((get(id).attrs!.check as { marks: object }).marks).toEqual({ "2026-12-29": [null, 1] });
});
