import { isClosed, parseRepeat, rollForward, zoneFor, type Entry, type Op, type Zone } from "@pa/shared";
import type { Api, StoredPhoto } from "../api/client";
import { createAssistant, type Assistant } from "../assistant/assistant";
import { createBrief, type Brief } from "../assistant/brief";
import { createData, deviceZone, type Data } from "../data/data";
import { createEdits, type Edits } from "../data/edits";
import type { LocalPhoto, Storage } from "../data/storage";
import { createTools, type Tools, type Trial } from "../tool/tools";

export type Core = {
  data: Data;
  edits: Edits;
  assistant: Assistant;
  brief: Brief;
  tools: Tools;
  /** The connection as it is now: Settings can change it. */
  api(): Api;
  /** Puts a photo on an item. Needs a connection, and changes nothing without one. */
  attachPhoto(entryId: string, photo: LocalPhoto): Promise<void>;
};

type Options = {
  storage: Storage;
  api(): Api;
  newId(): string;
  /** Reads a file on the phone. */
  read(uri: string): Promise<ArrayBuffer>;
  /** Asks for a sync soon. */
  schedule?(): void;
  now?(): Date;
  /** The name of the person whose notes these are. */
  me?(): string | undefined;
  /** Tries a small tool out of sight. Without it, tools are kept as they come. */
  trial?: Trial;
};

/** Puts the parts together. Tests make one with everything in memory. */
export function createCore(o: Options): Core {
  const data = createData({ storage: o.storage, sync: (req) => o.api().sync(req), now: o.now ?? (() => new Date()), newId: o.newId, schedule: o.schedule ?? (() => {}) });
  async function upload(photo: LocalPhoto): Promise<StoredPhoto> {
    const mime = "image/jpeg";
    const { key } = await o.api().upload(await o.read(photo.uri), mime);
    // A missing thumbnail only means the full picture is shown instead.
    const thumb = await o.read(photo.thumb).then((bytes) => o.api().upload(bytes, mime, key)).catch(() => undefined);
    return { key, ...(thumb ? { thumb_key: thumb.key } : {}), mime, width: photo.width, height: photo.height };
  }
  const assistant = createAssistant({ data, chat: (req, onEvent, signal) => o.api().chat(req, onEvent, signal), upload, me: o.me });
  return {
    data,
    edits: createEdits(data),
    assistant,
    brief: createBrief({ data, assistant }),
    tools: createTools({ data, api: o.api, trial: o.trial ?? (async () => []) }),
    api: o.api,
    async attachPhoto(entryId, photo) {
      const file = await upload(photo);
      const [id, at] = [data.newId(), data.now().toISOString()];
      const ops: Op[] = [
        { t: "entry", id, set: { kind: "image", title: "Photo", attrs: { file } }, at },
        { t: "link", id: data.newId(), from: id, to: entryId, relation: "attached_to", at },
      ];
      data.apply(ops);
    },
  };
}

/** Whether a connection that comes back should be used at once. */
export function waitsForNetwork(data: Data): boolean {
  const { sync, messages } = data.get();
  return sync.state === "offline" || [...messages.values()].some((m) => m.state === "queued");
}

/** What the server says while no phone has told it better. */
const UNKNOWN_ZONE = "UTC";

/** Days and times are meant where the phone is, also after travelling. */
export function followZone(data: Data, tz = deviceZone()): void {
  const { settings, entries } = data.get();
  if (settings.tz === tz) return;
  const at = data.now().toISOString();
  const moved = settings.tz === UNKNOWN_ZONE ? [] : [...entries.values()].flatMap((e) => sameClock(e, zoneFor(settings.tz), zoneFor(tz), at));
  data.apply([{ t: "settings", set: { tz }, at }, ...moved]);
}

/** The end of a day, and an hour that comes back every day, belong to the clock on the wall. Anything else is a moment that stays what it is. */
function sameClock(e: Entry, from: Zone, to: Zone, at: string): Op[] {
  if (e.deleted_at || isClosed(e)) return [];
  const repeats = !!parseRepeat(e.attrs?.repeat);
  const set: { due_at?: string; remind_at?: string } = {};
  for (const k of ["due_at", "remind_at"] as const) {
    const was = e[k];
    if (!was) continue;
    const { date, time } = from.toLocal(was);
    const is = to.toIso(date, time);
    if ((repeats || (k === "due_at" && time === "23:59")) && Date.parse(is) !== Date.parse(was)) set[k] = is;
  }
  return Object.keys(set).length ? [{ t: "entry", id: e.id, set, at }] : [];
}

/** Moves repeating events on once their day is over. */
export function rollEvents(data: Data): void {
  const { settings, entries } = data.get();
  const [zone, now] = [zoneFor(settings.tz), data.now()];
  const ops = [...entries.values()].flatMap((e): Op[] => {
    const set = rollForward(e, zone, now);
    return set ? [{ t: "entry", id: e.id, set, at: now.toISOString() }] : [];
  });
  if (ops.length) data.apply(ops);
}
