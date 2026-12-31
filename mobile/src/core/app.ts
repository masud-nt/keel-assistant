import { Appearance, AppState, Platform } from "react-native";
import Constants from "expo-constants";
import { getRandomBytes } from "expo-crypto";
import { fetch as streamingFetch } from "expo/fetch";
import { File } from "expo-file-system";
import { Image } from "expo-image";
import * as Network from "expo-network";
import * as SecureStore from "expo-secure-store";
import { openDatabaseSync } from "expo-sqlite";
import { ID_LENGTH, idFromBytes } from "@pa/shared";
import { createAccountApi } from "../account/api";
import { dropExports } from "../account/export";
import { createSession } from "../account/session";
import { createApi, type Api } from "../api/client";
import type { FetchLike } from "../api/http";
import { followDraft, useCompose } from "../assistant/compose";
import { sqliteStorage, type Sql } from "../data/sqlite";
import { tryTool } from "../tool/ToolView";
import { DEFAULT_PREFS, type Prefs } from "../data/storage";
import { tidyPhotos } from "../media/photos";
import { ringFor, startNotifications } from "../notify/expo";
import { setHaptics } from "../ui/haptics";
import { soon } from "../util/soon";
import { dropRecordings } from "../voice/expo";
import { startWidget } from "../widget/update";
import { setNow } from "./context";
import { createCore, followZone, rollEvents, waitsForNetwork, type Core } from "./core";
import { claim, fileOf, removeAll, tidyFiles } from "./files";
import { createHome } from "./home";
import { runLeave } from "./leave";

const SYNC_AFTER_EDIT = 1200;
/** How often to ask whether this person may still use Keel, on top of what syncing finds out. */
const ASK_AGAIN = 3 * 3_600_000;
const KEPT = "keel.session";

export const VERSION = Constants.expoConfig?.version ?? "";
/** Built in, so nobody has to type an address. Expo only fills this in where it is written out like this. */
const SERVER = process.env.EXPO_PUBLIC_API_URL ?? "";

const phone = Platform.constants as { Release?: string; Model?: string };
const headers = { "User-Agent": `Keel/${VERSION} (Linux; Android ${phone.Release ?? "?"}; ${phone.Model ?? "phone"})` };
const http: FetchLike = (url, init) => streamingFetch(url, { ...init, headers: { ...headers, ...(init.headers as Record<string, string>) } } as Parameters<typeof streamingFetch>[1]) as unknown as Promise<Response>;

export const accounts = createAccountApi(SERVER, http);
export const session = createSession({
  api: accounts,
  keep: {
    load: () => SecureStore.getItem(KEPT),
    save: (value) => (value ? SecureStore.setItem(KEPT, value) : void SecureStore.deleteItemAsync(KEPT)),
  },
});

function openSql(name: string): Sql & { close(): void } {
  const db = openDatabaseSync(name);
  db.execSync("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
  let closed = false;
  return {
    exec: (sql) => db.execSync(sql),
    all: <T,>(sql: string) => db.getAllSync<T>(sql),
    prepare(sql) {
      const statement = db.prepareSync(sql);
      return (...params) => statement.executeSync(params).lastInsertRowId;
    },
    // An answer can still arrive after someone has signed out. There is nowhere to keep it.
    transaction: (fn) => (closed ? undefined : db.withTransactionSync(fn)),
    close() {
      closed = true;
      db.closeSync();
    },
  };
}

function open(userId: string): { core: Core; close(): void } {
  claim(userId);
  const sql = openSql(fileOf(userId));
  let made: { token: string; api: Api } | undefined;
  // A moment after the last edit, so a burst of them travels together.
  const sending = soon(() => void core.data.sync(), SYNC_AFTER_EDIT);
  const core: Core = createCore({
    storage: sqliteStorage(sql),
    // Only ever with this person's own token, also when someone else has signed in meanwhile.
    api() {
      const { token = "", account } = session.store.getState();
      const own = account?.user.id === userId ? token : "";
      if (made?.token !== own) made = { token: own, api: createApi({ baseUrl: SERVER, token: own }, http) };
      return made.api;
    },
    newId: () => idFromBytes(getRandomBytes(ID_LENGTH)),
    read: (uri) => new File(uri).arrayBuffer(),
    schedule: sending.call,
    trial: tryTool,
    me: () => (session.store.getState().account?.user.id === userId ? session.store.getState().account?.user.name : undefined),
  });
  applyPrefs(core.data.get().prefs);
  const unwatch = core.data.store.subscribe((s, before) => {
    if (s.prefs !== before.prefs) applyPrefs(s.prefs);
  });
  const leaveDraft = followDraft(core.data);
  // Photos stay only as long as someone still wants to send them. Nothing can be adding one yet.
  tidyPhotos([...useCompose.getState().photos, ...[...core.data.get().messages.values()].flatMap((m) => m.photos ?? [])]);
  const hush = ringFor(core);
  const widget = startWidget(core);
  updateWidget = widget.soon;
  return {
    core,
    close() {
      sending.stop();
      leaveDraft();
      unwatch();
      hush();
      widget.stop();
      updateWidget = undefined;
      runLeave();
      applyPrefs(DEFAULT_PREFS);
      sql.close();
    },
  };
}
let updateWidget: (() => void) | undefined;

function forget(userId: string): void {
  removeAll(userId);
  tidyPhotos([]);
  dropExports();
  dropRecordings();
  void Image.clearMemoryCache();
  void Image.clearDiskCache();
}

function applyPrefs({ theme, haptics }: Prefs): void {
  Appearance.setColorScheme(theme === "system" ? "auto" : theme);
  setHaptics(haptics);
}

export const home = createHome({ session, accounts, open, forget });

/** Fetches what is new and answers whatever was waiting. */
export async function refresh(): Promise<void> {
  const { core } = home.store.getState();
  if (!core) return;
  followZone(core.data);
  await core.data.sync();
  if (home.store.getState().core !== core) return;
  followZone(core.data);
  rollEvents(core.data);
  await core.assistant.resume();
}

let tick: ReturnType<typeof setTimeout> | undefined;
let day = new Date().getDate();
/** Moves the app's clock on the minute, but only while someone can see it. */
function runClock(): void {
  clearTimeout(tick);
  const now = new Date();
  setNow(now);
  if (now.getDate() !== day) {
    day = now.getDate();
    void refresh();
  }
  if (AppState.currentState === "active") tick = setTimeout(runClock, 60_000 - (Date.now() % 60_000) + 20);
}

let asked = 0;
function askServer(): void {
  if (Date.now() - asked < ASK_AGAIN) return;
  asked = Date.now();
  void session.refresh();
}

let started = false;
/** Everything that has to run once, outside React. */
export function startApp(): void {
  if (started) return;
  started = true;
  tidyFiles();
  dropRecordings();
  startNotifications();
  runClock();
  AppState.addEventListener("change", (state) => {
    runClock();
    // Before leaving, so the home screen shows the day as it is now.
    updateWidget?.();
    if (state !== "active") return;
    void refresh();
    askServer();
  });
  Network.addNetworkStateListener((n) => {
    const { core } = home.store.getState();
    if (n.isInternetReachable && core && waitsForNetwork(core.data)) void refresh();
  });
  // Also after someone signs in.
  home.store.subscribe((s) => s.core && void refresh());
  void refresh();
  askServer();
}
