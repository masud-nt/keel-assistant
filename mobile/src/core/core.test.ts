import type { Entry, SyncResponse } from "@pa/shared";
import type { Api } from "../api/client";
import { ApiError } from "../api/http";
import { memoryStorage } from "../data/storage";
import { createCore, followZone, rollEvents, waitsForNetwork } from "./core";

const AT = "2026-12-30T05:00:00.000Z";
const answer = (tz: string): SyncResponse => ({ rejected: [], entries: [], links: [], messages: [], settings: { tz, brief_time: "08:00" }, cursor: "1", more: false });

it("keeps the phone's time zone, whatever the server had", async () => {
  const sync = jest.fn(async () => answer("UTC"));
  const { data } = createCore({ storage: memoryStorage(), api: () => ({ sync }) as unknown as Api, newId: () => "n", read: async () => new ArrayBuffer(0), now: () => new Date(AT) });
  await data.sync();
  followZone(data, "Asia/Dhaka");
  expect(data.get().settings).toEqual({ tz: "Asia/Dhaka", brief_time: "08:00" });
  expect(data.get().pending).toBe(1);
  // Nothing to say when it already fits.
  followZone(data, "Asia/Dhaka");
  expect(data.get().pending).toBe(1);
});

it("puts a photo on an item, and leaves nothing behind when the upload fails", async () => {
  let n = 0;
  const upload = jest.fn(async (_b: ArrayBuffer, _m: string, of?: string) => ({ key: of ? `t/${of}` : "k1" }));
  const core = createCore({ storage: memoryStorage(), api: () => ({ upload, sync: async () => answer("UTC") }) as unknown as Api, newId: () => `n${++n}`, read: async () => new ArrayBuffer(4), now: () => new Date(AT) });
  const id = core.edits.add({ kind: "task", title: "Fix the sign" })!;
  await core.attachPhoto(id, { uri: "a", thumb: "b", width: 10, height: 20 });
  const [photo] = [...core.data.get().entries.values()].filter((e) => e.kind === "image");
  expect(photo.attrs?.file).toEqual({ key: "k1", thumb_key: "t/k1", mime: "image/jpeg", width: 10, height: 20 });
  expect([...core.data.get().links.values()]).toMatchObject([{ from: photo.id, to: id, relation: "attached_to" }]);

  upload.mockRejectedValue(new Error("offline"));
  await expect(core.attachPhoto(id, { uri: "c", thumb: "d", width: 1, height: 1 })).rejects.toThrow("offline");
  expect([...core.data.get().entries.values()].filter((e) => e.kind === "image")).toHaveLength(1);
});

function keeping(entries: Array<Partial<Entry> & { id: string }>, tz: string, at = AT) {
  const storage = memoryStorage();
  storage.write({ settings: { tz }, entries: entries.map((e) => ({ kind: "task", title: e.id, status: "open", created_at: AT, updated_at: AT, ...e }) as Entry) });
  const { data } = createCore({ storage, api: () => ({ sync: async () => answer("UTC") }) as unknown as Api, newId: () => "n", read: async () => new ArrayBuffer(0), now: () => new Date(at) });
  return { data, get: (id: string) => data.get().entries.get(id)! };
}

it("after travelling, the end of a day and repeating hours are meant in the new place", () => {
  const dhaka = (t: string) => `${t}:00+06:00`;
  const { data, get } = keeping(
    [
      { id: "deadline", due_at: dhaka("2027-01-02T23:59") },
      { id: "pill", scheduled_for: "2026-12-30", remind_at: dhaka("2026-12-30T21:00"), attrs: { repeat: "daily" } },
      { id: "call", kind: "event", status: undefined, due_at: dhaka("2027-01-02T15:00"), remind_at: dhaka("2027-01-02T14:45") },
      { id: "finished", status: "done", due_at: dhaka("2026-12-01T23:59") },
    ],
    "Asia/Dhaka",
  );
  followZone(data, "Europe/London");
  expect(get("deadline").due_at).toBe("2027-01-02T23:59:00+00:00");
  expect(get("pill").remind_at).toBe("2026-12-30T21:00:00+00:00");
  // A call with someone stays at the same moment, wherever the phone is.
  expect(get("call")).toMatchObject({ due_at: dhaka("2027-01-02T15:00"), remind_at: dhaka("2027-01-02T14:45") });
  expect(get("finished").due_at).toBe(dhaka("2026-12-01T23:59"));
  expect(data.get().pending).toBe(3);
});
it("nothing moves when the server simply didn't know the zone yet", () => {
  const { data, get } = keeping([{ id: "pill", remind_at: "2026-12-30T15:00:00Z", attrs: { repeat: "daily" } }], "UTC");
  followZone(data, "Asia/Dhaka");
  expect(get("pill").remind_at).toBe("2026-12-30T15:00:00Z");
  expect(data.get().settings.tz).toBe("Asia/Dhaka");
});

it("moves repeating events on once their day is over", () => {
  const { data, get } = keeping(
    [
      { id: "standup", kind: "event", status: undefined, due_at: "2026-12-28T10:00:00+06:00", attrs: { repeat: "weekly:mon" } },
      { id: "party", kind: "event", status: undefined, due_at: "2026-12-28T20:00:00+06:00" },
      { id: "plants", scheduled_for: "2026-12-28", attrs: { repeat: "daily" } },
    ],
    "Asia/Dhaka",
  );
  rollEvents(data);
  expect(get("standup").due_at).toBe("2027-01-04T10:00:00+06:00");
  expect(get("party").due_at).toBe("2026-12-28T20:00:00+06:00");
  expect(get("plants").scheduled_for).toBe("2026-12-28");
  expect(data.get().pending).toBe(1);
  rollEvents(data);
  expect(data.get().pending).toBe(1);
});

it("knows when a connection that comes back is worth using at once", async () => {
  let online = true;
  const offline = () => Promise.reject(new ApiError(0, "network"));
  const core = createCore({ storage: memoryStorage(), api: () => ({ sync: () => (online ? Promise.resolve(answer("Asia/Dhaka")) : offline()), chat: offline }) as unknown as Api, newId: () => "m1", read: async () => new ArrayBuffer(0), now: () => new Date(AT) });
  await core.data.sync();
  expect(waitsForNetwork(core.data)).toBe(false);
  // Syncing worked, then the connection went, and only the message noticed.
  await core.assistant.send({ text: "Call the bank tomorrow" });
  expect(core.data.get().sync.state).toBe("idle");
  expect(waitsForNetwork(core.data)).toBe(true);

  const other = keeping([], "Asia/Dhaka").data;
  expect(waitsForNetwork(other)).toBe(false);
  online = false;
  core.data.dropMessage("m1");
  await core.data.sync();
  expect(waitsForNetwork(core.data)).toBe(true);
});
