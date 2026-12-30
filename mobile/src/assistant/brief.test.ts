import { zoneFor, type Entry } from "@pa/shared";
import { createCore } from "../core/core";
import { type Api } from "../api/client";
import { ApiError } from "../api/http";
import { setClock } from "../data/format";
import { todayOf } from "../data/derive";
import { memoryStorage } from "../data/storage";
import { createBrief, localBrief } from "./brief";

const AT = "2026-12-30T03:00:00.000Z"; // Wednesday, 09:00 in Dhaka
const zone = zoneFor("Asia/Dhaka");
const row = (id: string, p: Partial<Entry> = {}): Entry => ({ id, kind: "task", title: id, status: p.kind && p.kind !== "task" ? undefined : "open", created_at: AT, updated_at: AT, ...p });

function setup(entries: Entry[], chat: Api["chat"], storage = memoryStorage()) {
  storage.write({ entries, settings: { tz: "Asia/Dhaka" } });
  let n = 0;
  const core = createCore({ storage, api: () => ({ chat }) as Api, newId: () => `n${++n}`, read: async () => new ArrayBuffer(0), now: () => new Date(AT) });
  return { core, storage, brief: createBrief(core) };
}
const says = (text: string, ids: string[]): Api["chat"] => async (_req, on) => {
  on({ e: "action", action: { do: "top", ids } });
  on({ e: "text", d: text });
  on({ e: "done", model: "m" });
};
beforeEach(() => setClock("12"));

it("is written once a day and kept", async () => {
  const chat = jest.fn(says("Busy day.", ["deck", "gone"]));
  const t = setup([row("deck", { scheduled_for: "2026-12-30" })], chat);
  await Promise.all([t.brief.write(), t.brief.write()]);
  await t.brief.write();
  expect(chat).toHaveBeenCalledTimes(1);
  expect(t.brief.store.getState()).toEqual({ day: "2026-12-30", text: "Busy day.", top: ["deck", "gone"], state: "ready" });
  // After a restart it is still there.
  expect(createBrief(t.core).store.getState()).toMatchObject({ text: "Busy day.", state: "ready" });
  await t.brief.write(true);
  expect(chat).toHaveBeenCalledTimes(2);
});
it("says it itself when the assistant can't be reached, and asks again next time", async () => {
  let up = false;
  const t = setup([row("deck", { scheduled_for: "2026-12-30" })], async (req, on) => {
    if (!up) throw new ApiError(0, "network");
    return says("Hello.", [])(req, on);
  });
  await t.brief.write();
  expect(t.brief.store.getState()).toMatchObject({ state: "local", text: expect.stringContaining("deck") });
  up = true;
  await t.brief.write();
  expect(t.brief.store.getState()).toMatchObject({ state: "ready", text: "Hello." });
});
it("the phone's own brief covers the day, what matters and who is awaited", () => {
  const entries = [
    row("a", { title: "Fix checkout bug", due_at: "2026-12-30T17:00:00+06:00", priority: "high" }),
    row("b", { kind: "event", title: "Call with Nadia", due_at: "2026-12-30T15:00:00+06:00" }),
    row("c", { title: "Old thing", scheduled_for: "2026-12-20" }),
    row("d", { title: "Logo files", status: "waiting", due_at: "2026-12-31T23:59:00+06:00", attrs: { people: ["Tania"] } }),
  ];
  const text = (xs: Entry[]) => localBrief(todayOf(new Map(xs.map((e) => [e.id, e])), new Date(AT), zone), zone);
  expect(text(entries)).toBe("2 things today, and 1 from before. First is Call with Nadia at 3 pm. Fix checkout bug matters most. You're waiting on Tania for Logo files.");
  expect(text([])).toBe("Nothing is planned today.");
  expect(text([entries[2]])).toBe("Nothing is planned today, but 1 thing from before is still open.");
});
