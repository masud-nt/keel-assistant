import { createStore } from "zustand/vanilla";
import { applySet, type Entry, type Link, type Op, type Settings, type SyncRequest, type SyncResponse } from "@pa/shared";
import { ApiError } from "../api/http";
import { DEFAULT_PREFS, type Batch, type Draft, type LocalMessage, type Prefs, type Storage } from "./storage";

export type SyncState = "idle" | "running" | "offline" | "denied" | "error";

export type State = {
  entries: ReadonlyMap<string, Entry>;
  links: ReadonlyMap<string, Link>;
  messages: ReadonlyMap<string, LocalMessage>;
  settings: Settings;
  prefs: Prefs;
  /** Changes that haven't reached the server yet. */
  pending: number;
  /** Changes the server wouldn't take, since the app started. They are gone from the phone too. */
  refused: number;
  sync: { state: SyncState; at?: string };
};

export type Deps = {
  storage: Storage;
  sync(req: SyncRequest): Promise<SyncResponse>;
  now(): Date;
  newId(): string;
  /** Asks for a sync soon. Called after every edit. */
  schedule(): void;
};

const BATCH = 100;
const PAGE = 200;

/**
 * The user's memory on the phone. Screens read from here and edits land here first, so nothing waits for the network.
 * Every change is also put in an outbox, in the same transaction, and sent when the server can be reached.
 */
export function createData(deps: Deps) {
  const { storage } = deps;
  const saved = storage.load();
  let outbox = saved.outbox;
  let cursor = saved.cursor ?? null;

  const store = createStore<State>(() => ({
    entries: new Map(saved.entries.map((e) => [e.id, e])),
    links: new Map(saved.links.map((l) => [l.id, l])),
    // A message that was on its way when the app closed never got its answer.
    messages: new Map(saved.messages.map((m) => [m.id, m.state === "sending" ? { ...m, state: "queued" as const } : m])),
    settings: saved.settings ?? { tz: deviceZone() },
    prefs: { ...DEFAULT_PREFS, ...saved.prefs },
    pending: outbox.length,
    refused: 0,
    sync: { state: "idle" },
  }));
  const get = store.getState;

  /** Works ops into the given maps and lists what they touched. */
  function play(ops: Op[], entries: Map<string, Entry>, links: Map<string, Link>, messages: Map<string, LocalMessage>, settings: Settings) {
    const touched = { entries: new Set<string>(), links: new Set<string>(), messages: new Set<string>(), settings };
    for (const op of ops) {
      if (op.t === "entry") {
        entries.set(op.id, applySet(entries.get(op.id), op.id, op.set, op.at));
        touched.entries.add(op.id);
      } else if (op.t === "link") {
        links.set(op.id, { id: op.id, from: op.from, to: op.to, relation: op.relation, updated_at: op.at, ...(op.deleted ? { deleted_at: op.at } : {}) });
        touched.links.add(op.id);
      } else if (op.t === "message") {
        const { t: _, at, ...m } = op;
        const was = messages.get(op.id);
        const { deleted, ...kept } = m;
        const thread = m.thread ?? was?.thread;
        messages.set(op.id, { ...kept, ...(thread ? { thread } : {}), ...(deleted ? { content: "", receipt: undefined, deleted_at: at } : {}), created_at: was?.created_at ?? at });
        touched.messages.add(op.id);
      } else touched.settings = { ...touched.settings, ...op.set };
    }
    return touched;
  }

  function apply(ops: Op[]): void {
    if (!ops.length) return;
    const s = get();
    const [entries, links, messages] = [new Map(s.entries), new Map(s.links), new Map(s.messages)];
    const t = play(ops, entries, links, messages, s.settings);
    const seqs = storage.write({
      entries: [...t.entries].map((id) => entries.get(id)!),
      links: [...t.links].map((id) => links.get(id)!),
      messages: [...t.messages].map((id) => messages.get(id)!),
      ...(t.settings !== s.settings ? { settings: t.settings } : {}),
      push: ops,
    });
    outbox = [...outbox, ...ops.map((op, i) => ({ seq: seqs[i], op }))];
    store.setState({
      ...(t.entries.size ? { entries } : {}),
      ...(t.links.size ? { links } : {}),
      ...(t.messages.size ? { messages } : {}),
      settings: t.settings,
      pending: outbox.length,
    });
    deps.schedule();
  }

  /** Takes in one page from the server. Changes still waiting to be sent are played on top of it. */
  function merge(res: SyncResponse, sent: number[], reset: boolean): void {
    const s = get();
    const done = new Set(sent);
    outbox = outbox.filter((o) => !done.has(o.seq));
    const batch: Batch = { sent, cursor: res.cursor, reset };
    cursor = res.cursor;

    const entries = new Map(reset ? [] : s.entries);
    const links = new Map(reset ? [] : s.links);
    const messages = new Map(reset ? [...s.messages].filter(([, m]) => m.state) : s.messages);
    for (const e of res.entries) entries.set(e.id, e);
    for (const l of res.links) links.set(l.id, l);
    for (const m of res.messages) if (!messages.get(m.id)?.state) messages.set(m.id, m);
    const changed = { entries: new Set(res.entries.map((e) => e.id)), links: new Set(res.links.map((l) => l.id)), messages: new Set(res.messages.map((m) => m.id)) };
    const waiting = outbox.map((o) => o.op).filter((op) => reset || op.t === "settings" || (op.t === "entry" ? changed.entries : op.t === "link" ? changed.links : changed.messages).has(op.id));
    const t = play(waiting, entries, links, messages, res.settings);
    for (const id of t.entries) changed.entries.add(id);
    for (const id of t.links) changed.links.add(id);
    for (const id of t.messages) changed.messages.add(id);

    batch.entries = [...changed.entries].map((id) => entries.get(id)!);
    batch.links = [...changed.links].map((id) => links.get(id)!);
    batch.messages = [...changed.messages].map((id) => messages.get(id)!);
    const settings = same(t.settings, s.settings) ? s.settings : t.settings;
    if (settings !== s.settings) batch.settings = settings;
    storage.write(batch);
    store.setState({
      ...(reset || changed.entries.size ? { entries } : {}),
      ...(reset || changed.links.size ? { links } : {}),
      ...(reset || changed.messages.size ? { messages } : {}),
      settings,
      pending: outbox.length,
    });
  }

  async function run(): Promise<void> {
    let size = BATCH;
    let reset = false;
    for (;;) {
      const batch = outbox.slice(0, size);
      let res: SyncResponse;
      try {
        res = await deps.sync({ cursor: reset ? null : cursor, ops: batch.map((o) => o.op), limit: PAGE });
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 400) throw e;
        if (!batch.length) {
          // Nothing of ours to object to but the place where we left off.
          if (reset || !cursor) throw e;
          reset = true;
          continue;
        }
        // The server can't read one of these. Halve the batch until it stands alone, then let it go.
        if (batch.length > 1) size = Math.ceil(batch.length / 2);
        else {
          const bad = batch[0];
          console.warn("change dropped", e.message, bad.op.t);
          outbox = outbox.filter((o) => o.seq !== bad.seq);
          storage.write({ sent: [bad.seq] });
          store.setState({ refused: get().refused + 1 });
          size = BATCH;
          reset = true;
        }
        continue;
      }
      merge(res, batch.map((o) => o.seq), reset);
      reset = false;
      size = BATCH;
      if (res.rejected.length) {
        // What the phone shows no longer matches the server, so start again from the server's copy.
        console.warn("changes refused", res.rejected.length);
        store.setState({ refused: get().refused + res.rejected.length });
        reset = true;
        continue;
      }
      if (!res.more && !outbox.length) return;
    }
  }

  let running: Promise<boolean> | null = null;
  let again = false;
  /** Sends what is waiting and fetches the news. Never throws: returns whether it worked. */
  function sync(): Promise<boolean> {
    if (running) {
      again = true;
      return running;
    }
    store.setState({ sync: { ...get().sync, state: "running" } });
    running = (async () => {
      try {
        await run();
        store.setState({ sync: { state: "idle", at: deps.now().toISOString() } });
        return true;
      } catch (e) {
        const state: SyncState = e instanceof ApiError ? (e.status === 0 ? "offline" : e.status === 401 || e.status === 403 ? "denied" : "error") : "error";
        if (state === "error") console.warn("sync failed", e);
        store.setState({ sync: { ...get().sync, state }, pending: outbox.length });
        return false;
      } finally {
        running = null;
        if (again) {
          again = false;
          if (outbox.length) deps.schedule();
        }
      }
    })();
    return running;
  }

  return {
    store,
    get,
    newId: deps.newId,
    now: deps.now,
    apply,
    sync,
    /** Keeps a message on the phone only, while it waits for its answer. */
    saveMessage(m: LocalMessage): void {
      storage.write({ messages: [m] });
      store.setState({ messages: new Map(get().messages).set(m.id, m) });
    },
    dropMessage(id: string): void {
      storage.write({ dropMessages: [id] });
      const messages = new Map(get().messages);
      messages.delete(id);
      store.setState({ messages });
    },
    /** What was being written when the app was last closed. */
    draft: saved.draft,
    saveDraft(draft: Draft): void {
      storage.write({ draft });
    },
    setPrefs(p: Partial<Prefs>): void {
      const prefs = { ...get().prefs, ...p };
      storage.write({ prefs });
      store.setState({ prefs });
    },
  };
}
export type Data = ReturnType<typeof createData>;

/** What the shared rules work on. */
export const worldOf = (s: Pick<State, "entries" | "links" | "settings">) => ({ entries: s.entries.values(), links: s.links.values(), settings: s.settings });

const same = (a: Settings, b: Settings) => a.tz === b.tz && a.brief_time === b.brief_time && a.review_time === b.review_time;

export function deviceZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}
