import { AppState, Platform } from "react-native";
import * as N from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { createStore } from "zustand/vanilla";
import { zoneFor } from "@pa/shared";
import type { Core } from "../core/core";
import { indexOf } from "../data/derive";
import { soon } from "../util/soon";
import { planNotifications, type Channel, type Planned } from "./plan";
import { captured, difference, outdated, OWN, respond, type Reply } from "./respond";

const TASK = "keel-notification-actions";
const CAPTURE_CHANNEL = "capture";

export type Permission = { /** Undefined until it is known. */ allowed?: boolean; canAsk: boolean };
/** Whether this phone lets Keel ring. */
export const permission = createStore<Permission>(() => ({ canAsk: true }));

let core: Core | undefined;
/** Opens a page. Set once there is something to open it in. */
let open: ((path: string) => void) | undefined;
let waitingPath: string | undefined;

function show(path: string): void {
  if (open) open(path);
  else waitingPath = path;
}
export function whenTapped(go: (path: string) => void): () => void {
  open = go;
  if (waitingPath) go(waitingPath);
  waitingPath = undefined;
  return () => {
    open = undefined;
  };
}

type Attached = { entryId?: string; open?: string; turn?: string; slot?: Planned["slot"] };
/** A task gets it the way Android keeps it, as text. Everywhere else expo-notifications has unpacked it already. */
function attachedTo(n: N.Notification): Attached {
  const content = n.request.content as { data?: Attached | null; dataString?: string };
  return content.data ?? (content.dataString ? (JSON.parse(content.dataString) as Attached) : {});
}

const replyOf = (r: N.NotificationResponse): Reply => {
  const { identifier } = r.notification.request;
  const plain = r.actionIdentifier === N.DEFAULT_ACTION_IDENTIFIER;
  return { action: plain ? "open" : r.actionIdentifier, ...attachedTo(r.notification), text: r.userText, key: `${identifier}|${r.actionIdentifier}|${r.notification.date}|${r.userText ?? ""}` };
};

async function handle(response: N.NotificationResponse): Promise<void> {
  if (!core) return;
  const reply = replyOf(response);
  const path = await respond(core, reply).catch((e: unknown) => {
    console.warn("notification not handled", e instanceof Error ? e.message : e);
    return undefined;
  });
  if (path) return show(path);
  const { identifier } = response.notification.request;
  // Android leaves a notification in place after one of its buttons is used.
  if (reply.action === "capture") await showCapture(captured(core));
  else if (identifier !== OWN.capture) await N.dismissNotificationAsync(identifier).catch(() => {});
  // The phone puts a closed Keel back to sleep when this returns. What has to ring is settled before the network is tried.
  await replan();
  await core?.data.sync();
  await replan();
}

// Runs when a button is used while the app is closed. It has to be known before anything else happens.
TaskManager.defineTask<N.NotificationTaskPayload>(TASK, async ({ data }) => {
  if (data && "actionIdentifier" in data) await handle(data as N.NotificationResponse);
});

async function prepare(): Promise<void> {
  if (Platform.OS === "android") {
    const { HIGH, MAX, DEFAULT, LOW } = N.AndroidImportance;
    const visible = N.AndroidNotificationVisibility.PUBLIC;
    const alarm = { usage: N.AndroidAudioUsage.ALARM, contentType: N.AndroidAudioContentType.SONIFICATION, flags: { enforceAudibility: true, requestHardwareAudioVideoSynchronization: false } };
    // Without a sound of its own a channel uses the one the phone's owner chose for notifications.
    const channels: Record<Channel | typeof CAPTURE_CHANNEL, N.NotificationChannelInput> = {
      alarms: { name: "Urgent alarms", description: "Urgent items. Loud, also when the phone is silent.", importance: MAX, sound: "keel_bell.wav", audioAttributes: alarm, bypassDnd: true, vibrationPattern: [0, 500, 250, 500, 250, 800], lockscreenVisibility: visible },
      reminders: { name: "Reminders", description: "Reminders, deadlines and events.", importance: HIGH, vibrationPattern: [0, 180, 120, 180], lockscreenVisibility: visible },
      rhythm: { name: "Brief and review", description: "Your morning brief and evening review.", importance: DEFAULT },
      capture: { name: "Quick capture", description: "Stays in the notification area so you can note something without opening Keel.", importance: LOW, sound: null, showBadge: false },
    };
    for (const [id, channel] of Object.entries(channels)) await N.setNotificationChannelAsync(id, channel);
  }
  const quiet = { opensAppToForeground: false };
  await N.setNotificationCategoryAsync("item", [
    { identifier: "done", buttonTitle: "Done", options: quiet },
    { identifier: "snooze", buttonTitle: "In an hour", options: quiet },
    { identifier: "tomorrow", buttonTitle: "Tomorrow", options: quiet },
  ]);
  await N.setNotificationCategoryAsync("once", [{ identifier: "done", buttonTitle: "Done", options: quiet }]);
  await N.setNotificationCategoryAsync("event", [{ identifier: "tomorrow", buttonTitle: "Move to tomorrow", options: quiet }]);
  await N.setNotificationCategoryAsync("capture", [{ identifier: "capture", buttonTitle: "Write", textInput: { placeholder: "What's on your mind?", submitButtonTitle: "Save" }, options: quiet }]);
}

const schedule = (p: Planned, event: boolean) =>
  N.scheduleNotificationAsync({
    identifier: p.id,
    content: { title: p.title, body: p.body, data: { ...(p.entryId ? { entryId: p.entryId } : {}), ...(p.open ? { open: p.open } : {}), ...(p.turn ? { turn: p.turn } : {}), ...(p.slot ? { slot: p.slot } : {}) } satisfies Attached, sound: "default", ...(p.entryId && !p.tool ? { categoryIdentifier: p.once ? "once" : event ? "event" : "item" } : {}), ...(p.channel === "alarms" ? { priority: N.AndroidNotificationPriority.MAX } : {}) },
    trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: new Date(p.at), channelId: p.channel, delivery: p.channel === "alarms" ? "alarmClock" : "bestEffort" },
  });

let running: Promise<void> | undefined;
let again = false;
/** Android drops an app's alarms when it force-stops it, which some phones do to save battery. The list of what was scheduled outlives that. */
let doubtful = true;
/** Makes the phone's schedule match the user's data. One runs at a time, and it ends once nothing has changed meanwhile. */
function replan(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  const work = async () => {
    do {
      again = false;
      await matchSchedule().catch((e: unknown) => console.warn("reminders not scheduled", e instanceof Error ? e.message : e));
    } while (again);
  };
  running = work().finally(() => {
    running = undefined;
  });
  return running;
}

async function matchSchedule(): Promise<void> {
  const mine = core;
  if (!mine || !permission.getState().allowed) return;
  const s = mine.data.get();
  const zone = zoneFor(s.settings.tz);
  const planned = planNotifications({ entries: s.entries, settings: s.settings, prefs: s.prefs, now: mine.data.now(), zone, projectOf: indexOf(s.entries, s.links).projectOf });
  const have = (await N.getAllScheduledNotificationsAsync()).map((r) => r.identifier);
  const { add, cancel } = difference(planned, have, doubtful);
  // Someone who signs out meanwhile must not find the rest of their reminders scheduled after all.
  const left = () => core !== mine;
  for (const id of cancel) if (!left()) await N.cancelScheduledNotificationAsync(id);
  for (const p of add) if (!left()) await schedule(p, !!p.entryId && s.entries.get(p.entryId)?.kind === "event");
  if (left()) return;
  doubtful = false;
  const shown = (await N.getPresentedNotificationsAsync()).map((n) => ({ id: n.request.identifier, ...attachedTo(n) }));
  for (const id of outdated(shown, s.entries, zone)) await N.dismissNotificationAsync(id);
}

/** Takes everything off the phone that belongs to someone who has left, also what was being scheduled at that moment. */
async function clearAll(): Promise<void> {
  const clear = async () => {
    await N.cancelAllScheduledNotificationsAsync().catch(() => {});
    await N.dismissAllNotificationsAsync().catch(() => {});
  };
  const busy = running;
  await clear();
  if (!busy) return;
  await busy;
  // Whoever has signed in since has their own reminders by now, and the next look at the schedule removes the others.
  if (core) await replan();
  else await clear();
}

/** A quiet notification that takes text. */
async function showCapture(news?: string): Promise<void> {
  if (!core?.data.get().prefs.capture || !permission.getState().allowed) return N.dismissNotificationAsync(OWN.capture).catch(() => {});
  await N.scheduleNotificationAsync({
    identifier: OWN.capture,
    content: { title: "Tell Keel something", body: news ?? "Use Write to note it without opening the app.", data: { open: "capture" }, sticky: true, autoDismiss: false, sound: false, categoryIdentifier: "capture", priority: N.AndroidNotificationPriority.LOW },
    trigger: { channelId: CAPTURE_CHANNEL },
  }).catch((e: unknown) => console.warn("quick capture not shown", e instanceof Error ? e.message : e));
}

async function check(): Promise<void> {
  const { granted, canAskAgain } = await N.getPermissionsAsync();
  const before = permission.getState().allowed;
  permission.setState({ allowed: granted, canAsk: canAskAgain });
  if (granted && !before) {
    void replan();
    void showCapture();
  }
}

/** Asks Android to let Keel ring. Returns whether it may. */
export async function askPermission(): Promise<boolean> {
  await N.requestPermissionsAsync();
  await check();
  return !!permission.getState().allowed;
}

/** Sets up what is the same for everyone. Runs once, after `ringFor` when someone is signed in. */
export function startNotifications(): void {
  N.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });
  N.addNotificationResponseReceivedListener((r) => void handle(r));
  void prepare().then(check);
  void N.registerTaskAsync(TASK).catch((e: unknown) => console.warn("notification buttons limited", e instanceof Error ? e.message : e));
  AppState.addEventListener("change", (state) => {
    if (state !== "active") return;
    void check();
    void replan();
  });
  // What is still scheduled then belongs to someone who has left.
  if (!core) void clearAll();
}

/** Rings for this person until the returned function is called. Then nothing of theirs is left on the phone's lock screen. */
export function ringFor(c: Core): () => void {
  core = c;
  // A burst of edits is one change of plans.
  const plans = soon(() => void replan(), 700);
  const stop = c.data.store.subscribe((s, before) => {
    if (s.entries !== before.entries || s.links !== before.links || s.settings !== before.settings || s.prefs !== before.prefs) plans.call();
    if (s.prefs.capture !== before.prefs.capture) void showCapture();
  });
  plans.call();
  void showCapture();
  // The tap that started the app.
  const last = N.getLastNotificationResponse();
  if (last) {
    N.clearLastNotificationResponse();
    void handle(last);
  }
  return () => {
    stop();
    plans.stop();
    core = undefined;
    void clearAll();
  };
}

/** Rings at a moment that has nothing to do with the user's items: the end of a focus session. */
export async function ringAt(id: string, at: number, title: string, body: string): Promise<void> {
  if (!permission.getState().allowed) return;
  await N.scheduleNotificationAsync({ identifier: id, content: { title, body, sound: "default" }, trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: "reminders" } });
}
export const stopRing = (id: string): Promise<void> => N.cancelScheduledNotificationAsync(id).catch(() => {});
