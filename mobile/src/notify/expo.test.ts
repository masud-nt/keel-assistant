import { AppState } from "react-native";
import * as N from "expo-notifications";
import { zoneFor } from "@pa/shared";
import type { Api } from "../api/client";
import { createCore, type Core } from "../core/core";
import { memoryStorage } from "../data/storage";
import { ringFor, startNotifications } from "./expo";

const mockScheduled = new Map<string, { content: { title: string } }>();
let mockShown: string[] = [];
/** Makes every call to Android take a turn of the event loop, as it does on a phone. */
const mockSlow = <T,>(f: () => T) => new Promise<T>((done) => void setImmediate(() => done(f())));
let mockTask: ((p: { data: unknown }) => Promise<void>) | undefined;

jest.mock("expo-task-manager", () => ({ defineTask: (_: string, run: typeof mockTask) => (mockTask = run) }));
jest.mock("expo-notifications", () => {
  const nothing = jest.fn(async () => undefined);
  return {
    DEFAULT_ACTION_IDENTIFIER: "tap",
    AndroidImportance: {},
    AndroidNotificationVisibility: {},
    AndroidAudioUsage: {},
    AndroidAudioContentType: {},
    AndroidNotificationPriority: {},
    SchedulableTriggerInputTypes: { DATE: "date" },
    setNotificationChannelAsync: nothing,
    setNotificationCategoryAsync: nothing,
    setNotificationHandler: jest.fn(),
    registerTaskAsync: nothing,
    addNotificationResponseReceivedListener: jest.fn(),
    getPermissionsAsync: async () => ({ granted: true, canAskAgain: true }),
    getLastNotificationResponse: () => null,
    getAllScheduledNotificationsAsync: () => mockSlow(() => [...mockScheduled.keys()].map((identifier) => ({ identifier }))),
    getPresentedNotificationsAsync: async () => mockShown.map((identifier) => ({ request: { identifier, content: { data: {} } } })),
    scheduleNotificationAsync: (n: { identifier: string; content: { title: string } }) => mockSlow(() => void mockScheduled.set(n.identifier, n)),
    cancelScheduledNotificationAsync: (id: string) => mockSlow(() => void mockScheduled.delete(id)),
    cancelAllScheduledNotificationsAsync: () => mockSlow(() => mockScheduled.clear()),
    dismissNotificationAsync: async (id: string) => void (mockShown = mockShown.filter((x) => x !== id)),
    dismissAllNotificationsAsync: async () => void (mockShown = []),
  };
});

const AT = "2026-12-30T05:00:00.000Z"; // 11:00 in Dhaka
let n = 0;
function person(): Core {
  const storage = memoryStorage();
  storage.write({ settings: { tz: "Asia/Dhaka", brief_time: "", review_time: "" } });
  return createCore({ storage, api: () => ({ sync: () => Promise.reject(new Error("offline")) }) as unknown as Api, newId: () => `n${++n}`, read: async () => new ArrayBuffer(0), now: () => new Date(AT) });
}
const titles = () => [...mockScheduled.values()].map((x) => x.content.title).sort();
const settle = async (turns = 60) => {
  for (let i = 0; i < turns; i++) await new Promise<void>((r) => void setImmediate(() => r()));
};
const look = (state: "active" | "background") => {
  AppState.currentState = state;
  for (const [, listen] of (AppState.addEventListener as jest.Mock).mock.calls) listen(state);
};
const remind = (core: Core, title: string) => core.edits.add({ kind: "task", title, remind: "2026-12-30T16:00:00+06:00" })!;

let stop: (() => void) | undefined;
beforeAll(async () => {
  AppState.currentState = "active";
  // Left behind by someone who is no longer signed in.
  mockScheduled.set("old", { content: { title: "Someone else's reminder" } });
  startNotifications();
  await settle();
});
afterEach(async () => {
  stop?.();
  stop = undefined;
  look("active");
  await settle();
});

it("nothing of a former account is left to ring", () => {
  expect(titles()).toEqual([]);
});

it("schedules at once when Keel isn't in front, because timers stand still there", async () => {
  const core = person();
  stop = ringFor(core);
  look("background");
  await settle();
  remind(core, "Answered while the phone was locked");
  await settle();
  expect(titles()).toEqual(["Answered while the phone was locked"]);
});

it("what was about to be scheduled is scheduled on the way out", async () => {
  const core = person();
  stop = ringFor(core);
  remind(core, "Just typed");
  await settle();
  expect(titles()).toEqual([]);
  look("background");
  await settle();
  expect(titles()).toEqual(["Just typed"]);
});

/** When the only reminder on the phone rings. */
const ringsAt = () => zoneFor("Asia/Dhaka").toLocal(([...mockScheduled.values()][0] as unknown as { trigger: { date: Date } }).trigger.date);
/** A button press as Android reports it: to the task what was attached is still text, only listeners get it unpacked. */
let presses = 0;
const press = (actionIdentifier: string, entryId: string) => {
  const [identifier] = mockScheduled.keys();
  const date = ++presses;
  const report = (content: object) => ({ actionIdentifier, notification: { date, request: { identifier, content } } });
  return { task: () => mockTask!({ data: report({ dataString: JSON.stringify({ entryId }) }) }), listener: () => (N.addNotificationResponseReceivedListener as jest.Mock).mock.calls[0][0](report({ data: { entryId } })) };
};

it("a button used while Keel is closed has done its work before the phone puts it back to sleep", async () => {
  const core = person();
  stop = ringFor(core);
  look("background");
  const id = remind(core, "Call the bank");
  await settle();
  expect(titles()).toEqual(["Call the bank"]);
  await press("tomorrow", id).task();
  expect(ringsAt()).toEqual({ date: "2026-12-31", time: "16:00" });
});

it("a button used in the background, which Android reports twice, does its work once", async () => {
  const core = person();
  stop = ringFor(core);
  look("background");
  const id = remind(core, "Call the bank");
  await settle();
  const edited = jest.spyOn(core.edits, "set");
  const pressed = press("snooze", id);
  const working = pressed.task();
  pressed.listener();
  await working;
  await settle();
  expect(edited).toHaveBeenCalledTimes(1);
  expect(ringsAt()).toEqual({ date: "2026-12-30", time: "12:00" });
});

it("signing out while reminders are being scheduled leaves none of them", async () => {
  const core = person();
  for (let i = 0; i < 20; i++) remind(core, `Secret ${i}`);
  look("background");
  stop = ringFor(core);
  await settle(8);
  expect(mockScheduled.size).toBeGreaterThan(0);
  stop();
  stop = undefined;
  await settle();
  expect(titles()).toEqual([]);
});
