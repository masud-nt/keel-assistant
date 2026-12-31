import { createStore } from "zustand/vanilla";
import {
  applySet,
  buildContext,
  createResolver,
  summarise,
  undoOps,
  zoneFor,
  type Action,
  type Block,
  type Change,
  type ChatRequest,
  type EntryOp,
  type Mode,
  type Op,
  type StreamEvent,
  type Turn,
} from "@pa/shared";
import { type StoredPhoto } from "../api/client";
import { ApiError } from "../api/http";
import { worldOf, type Data } from "../data/data";
import type { LocalMessage, LocalPhoto } from "../data/storage";
import { nameFor } from "./thread";

export type Problem = NonNullable<LocalMessage["problem"]>;

export class AssistantError extends Error {
  constructor(public problem: Problem) {
    super(problem);
    this.name = "AssistantError";
  }
}

/** The answer being written right now. */
export type Draft = { messageId: string; text: string; changes: Change[]; blocks: Block[] };
export type Progress = { actions: Action[]; text: string };

type Deps = {
  data: Data;
  chat(req: ChatRequest, onEvent: (event: StreamEvent) => void, signal?: AbortSignal): Promise<void>;
  upload(photo: LocalPhoto): Promise<StoredPhoto>;
  me?(): string | undefined;
};

/** For an answer that asked for changes and turned out to need none. */
const ALREADY = "Nothing to change, it was already like that.";
const HISTORY = 6;
/** How many of the last answers "it" and "that" can point back to. */
const RECENT_ANSWERS = 2;

const byTime = (a: LocalMessage, b: LocalMessage) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0);

const VERBS: Partial<Record<Change["op"], string>> = { created: "saved", completed: "finished", dropped: "dropped", deleted: "deleted", rescheduled: "moved", reminder_set: "set a reminder for", setting: "changed the time of" };

/** What an answer did, in the words the assistant would use to look back on it. */
function recap(changes: Change[]): string {
  const groups = new Map<string, string[]>();
  for (const c of changes.slice(0, 8)) {
    const verb = VERBS[c.op] ?? "updated";
    groups.set(verb, [...(groups.get(verb) ?? []), c.title ?? "an item"]);
  }
  // Its own words may have promised it. This is what the card said.
  const missed = changes.flatMap((c) => (c.unread ? [`${c.unread.track !== undefined ? "Tracking" : c.unread.remind ? "A reminder" : "A date"} was NOT set for ${c.title ?? "an item"}: "${c.unread.track ?? c.unread.remind ?? c.unread.due ?? c.unread.day}" wasn't clear.`] : []));
  const did = groups.size ? `You ${[...groups].map(([verb, titles]) => `${verb} ${titles.join(", ")}`).join("; ")}.` : "";
  return did || missed.length ? `(${[did, ...missed].filter(Boolean).join(" ")})` : "";
}

function problemOf(e: unknown): Problem {
  if (e instanceof AssistantError) return e.problem;
  if (e instanceof ApiError && e.status === 0) return "offline";
  if (e instanceof ApiError && e.status === 429) return e.code === "daily_limit" ? "limit" : "quota";
  console.warn("answer failed", e instanceof Error ? e.message : e);
  return "unavailable";
}

/** Sends messages, one at a time, and turns the answers into changes. Whatever can't be answered now waits its turn. */
export function createAssistant({ data, chat, upload, me }: Deps) {
  const store = createStore<{ draft?: Draft }>(() => ({}));
  const zone = () => zoneFor(data.get().settings.tz);

  /** Asks the server and passes on each action and piece of text. */
  async function converse(p: { mode: Mode; text: string; focusId?: string; thread?: string; photos?: StoredPhoto[]; answering?: string; written?: Date; signal?: AbortSignal }, on: { action(a: Action): void; text(d: string): void }): Promise<string | undefined> {
    const s = data.get();
    const past = [...s.messages.values()].filter((m) => !m.state && !m.deleted_at && m.thread === p.thread && m.id !== p.answering).sort(byTime).slice(-HISTORY);
    const turns = past.map((m): Turn => {
      const receipt = m.receipt?.undone ? "(They undid this.)" : recap(m.receipt?.changes ?? []);
      return { role: m.role, text: [m.content, receipt].filter(Boolean).join(" ") || (m.role === "user" ? "(a photo)" : "(nothing to say)") };
    });
    const recentIds = past
      .filter((m) => m.role === "assistant" && !m.receipt?.undone)
      .slice(-RECENT_ANSWERS)
      .flatMap((m) => m.receipt?.changes ?? [])
      .flatMap((c) => (c.entry_id && c.kind !== "project" ? [c.entry_id] : []));
    const context = buildContext({ mode: p.mode, text: p.text, entries: s.entries.values(), links: s.links.values(), turns, zone: zone(), settings: s.settings, now: p.written ?? data.now(), focusId: p.focusId, recentIds });
    let model: string | undefined;
    let failed: Problem | undefined;
    await chat(
      { mode: p.mode, text: p.text, context, ...(p.photos?.length ? { photos: p.photos.map(({ key, mime }) => ({ key, mime })) } : {}) },
      (event) => {
        if (event.e === "action") on.action(event.action);
        else if (event.e === "text") on.text(event.d);
        else if (event.e === "done") model = event.model;
        else failed = event.code === "quota" ? "quota" : "unavailable";
      },
      p.signal,
    );
    if (failed) throw new AssistantError(failed);
    return model;
  }

  async function answer(waiting: LocalMessage): Promise<Problem | undefined> {
    // The conversation reads in the order things were answered.
    const at = data.now().toISOString();
    const written = new Date(waiting.written ?? waiting.created_at);
    let message: LocalMessage = { ...waiting, written: written.toISOString(), created_at: at, state: "sending", problem: undefined };
    data.saveMessage(message);
    const draft: Draft = { messageId: message.id, text: "", changes: [], blocks: [] };
    const show = () => store.setState({ draft: { ...draft } });
    show();
    try {
      for (const [i, p] of (message.photos ?? []).entries()) {
        if (p.stored) continue;
        const stored = await upload(p);
        message = { ...message, photos: message.photos!.map((x, j) => (j === i ? { ...x, stored } : x)) };
        data.saveMessage(message);
      }
      const photos = (message.photos ?? []).map((p) => p.stored!);
      const images = photos.map((file): EntryOp => ({ t: "entry", id: data.newId(), set: { kind: "image", title: "Photo", source_message: message.id, attrs: { file } }, at, cause: message.id }));

      let resolver: ReturnType<typeof createResolver> | undefined;
      // Made when it is first needed, so it knows about edits made while the answer was on its way.
      const resolve = () =>
        (resolver ??= createResolver({
          entries: [...data.get().entries.values(), ...images.map((op) => applySet(undefined, op.id, op.set, op.at))],
          links: data.get().links.values(),
          settings: data.get().settings,
          me: me?.(),
          zone: zone(),
          now: data.now(),
          written,
          newId: data.newId,
          cause: message.id,
          photos: images.map((op) => op.id),
          focusId: message.focusId,
        }));
      const model = await converse(
        { mode: "chat", text: message.content, focusId: message.focusId, thread: message.thread, photos, answering: message.id, written },
        {
          action(a) {
            if (a.do === "show") draft.blocks = [...draft.blocks, a.block];
            else {
              const change = resolve().apply(a);
              if (change) draft.changes = [...draft.changes, change];
            }
            show();
          },
          text(d) {
            draft.text += d;
            show();
          },
        },
      );
      const { ops, changes } = resolve().finish();
      const thread = message.thread ? { thread: message.thread } : {};
      const receipt = changes.length || draft.blocks.length ? { changes, summary: summarise(changes), ...(draft.blocks.length ? { blocks: draft.blocks } : {}) } : undefined;
      data.apply([
        ...images,
        ...ops,
        { t: "message", id: message.id, role: "user", content: message.content, ...thread, at },
        { t: "message", id: data.newId(), role: "assistant", content: draft.text.trim() || (receipt ? "" : ALREADY), ...(receipt ? { receipt } : {}), ...(model ? { model } : {}), ...thread, at: after(at, data.now()) },
      ]);
      return undefined;
    } catch (e) {
      const problem = problemOf(e);
      data.saveMessage({ ...message, state: "queued", problem });
      return problem;
    } finally {
      store.setState({ draft: undefined });
    }
  }

  let working: Promise<void> | null = null;
  async function work(): Promise<void> {
    const tried = new Set<string>();
    // With nothing to do, the work would otherwise be over before `working` is set, and block everything after it.
    await null;
    try {
      for (;;) {
        const next = [...data.get().messages.values()].filter((m) => m.state && !tried.has(m.id)).sort(byTime)[0];
        if (!next) return;
        tried.add(next.id);
        const problem = await answer(next);
        // The next message would run into the same thing.
        if (problem && problem !== "unavailable") return;
      }
    } finally {
      working = null;
    }
  }
  /** Answers whatever is waiting. */
  const resume = (): Promise<void> => (working ??= work());

  return {
    store,
    resume,
    send(p: { text: string; photos?: LocalPhoto[]; focusId?: string; threadId?: string }): Promise<void> {
      const content = p.text.trim();
      if (!content && !p.photos?.length) return Promise.resolve();
      data.saveMessage({
        id: data.newId(),
        role: "user",
        content,
        created_at: data.now().toISOString(),
        state: "queued",
        ...(p.photos?.length ? { photos: p.photos } : {}),
        ...(p.focusId ? { focusId: p.focusId } : {}),
        ...(p.threadId ? { thread: p.threadId } : {}),
      });
      return resume();
    },

    /** Takes back everything an answer changed. */
    undo(messageId: string): void {
      const m = data.get().messages.get(messageId);
      if (!m?.receipt || m.receipt.undone) return;
      const ops = undoOps(m.receipt.changes, worldOf(data.get()), data.now().toISOString());
      data.apply([...ops, { t: "message", id: m.id, role: m.role, content: m.content, receipt: { ...m.receipt, undone: true }, ...(m.model ? { model: m.model } : {}), at: m.created_at }]);
    },

    /** Starts another conversation. They all share the same memory. */
    begin(text: string): string {
      const id = data.newId();
      data.apply([{ t: "entry", id, set: { kind: "thread", title: nameFor(text) }, at: data.now().toISOString() }]);
      return id;
    },
    /** Removes the words of a conversation for good. What was saved from them stays. */
    clear(threadId: string | undefined): void {
      const at = data.now().toISOString();
      const own = [...data.get().messages.values()].filter((m) => m.thread === threadId && !m.deleted_at);
      for (const m of own) if (m.state) data.dropMessage(m.id);
      data.apply([
        ...own.filter((m) => !m.state).map((m): Op => ({ t: "message", id: m.id, role: m.role, content: "", deleted: true, at })),
        ...(threadId ? [{ t: "entry", id: threadId, set: { deleted: true }, at } as Op] : []),
      ]);
    },

    /** Asks for something that isn't part of the conversation: a brief, a plan, steps. Changes nothing by itself. */
    async ask(p: { mode: Exclude<Mode, "chat">; text?: string; focusId?: string }, onProgress?: (p: Progress) => void, signal?: AbortSignal): Promise<Progress> {
      let progress: Progress = { actions: [], text: "" };
      const step = (next: Partial<Progress>) => {
        progress = { ...progress, ...next };
        onProgress?.(progress);
      };
      try {
        await converse({ ...p, text: p.text ?? "", signal }, { action: (a) => step({ actions: [...progress.actions, a] }), text: (d) => step({ text: progress.text + d }) });
        return progress;
      } catch (e) {
        throw e instanceof AssistantError ? e : new AssistantError(problemOf(e));
      }
    },
  };
}
export type Assistant = ReturnType<typeof createAssistant>;

const after = (at: string, now: Date): string => new Date(Math.max(now.getTime(), Date.parse(at) + 1)).toISOString();
