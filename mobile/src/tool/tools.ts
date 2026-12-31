import { createStore } from "zustand/vanilla";
import type { Entry } from "@pa/shared";
import type { Api } from "../api/client";
import { ApiError } from "../api/http";
import type { Data } from "../data/data";

export type ToolStage = "building" | "trying" | "repairing";
export type ToolState = { stage?: ToolStage; problem?: string; /** What was asked when that went wrong. */ ask?: string };
/** Runs a tool out of sight, and returns what went wrong. */
export type Trial = (html: string, data: unknown) => Promise<string[]>;

const text = (e: Entry | undefined, key: string): string | undefined => (typeof e?.attrs?.[key] === "string" ? (e.attrs[key] as string) : undefined);
export const htmlOf = (e: Entry): string | undefined => text(e, "html");
/** What it should become, while that hasn't been built. */
export const askedOf = (e: Entry): string | undefined => text(e, "asked");

function problemOf(e: unknown): string {
  if (e instanceof ApiError && e.status === 0) return "This needs a connection.";
  if (e instanceof ApiError && e.code === "daily_limit") return "You've used what you have for today. It starts again tomorrow.";
  if (e instanceof ApiError && e.status === 429) return "Today's free allowance is used up.";
  if (e instanceof ApiError && e.status === 422) return "Nothing useful came of that. Try saying it another way.";
  return "That didn't work just now.";
}

/** Has small tools built, tries them, and keeps what works. */
export function createTools({ data, api, trial }: { data: Data; api(): Api; trial: Trial }) {
  const store = createStore<Record<string, ToolState>>(() => ({}));
  const say = (id: string, state: ToolState) => store.setState({ [id]: state });
  const busy = new Set<string>();

  async function build(id: string): Promise<void> {
    const e = data.get().entries.get(id);
    const ask = e && askedOf(e);
    if (!ask || busy.has(id)) return;
    busy.add(id);
    const old = htmlOf(e);
    try {
      say(id, { stage: "building" });
      let { html } = await api().tool({ ask, ...(old ? { html: old } : {}) });
      say(id, { stage: "trying" });
      let problems = await trial(html, e.attrs?.data);
      if (problems.length) {
        say(id, { stage: "repairing" });
        const whole = [text(e, "ask"), ask].filter(Boolean).join(". ");
        ({ html } = await api().tool({ ask: whole, html, problems: problems.slice(0, 5) }));
        problems = await trial(html, e.attrs?.data);
      }
      if (problems.length) {
        console.warn("tool failed its trial", problems.join("; "));
        return say(id, { problem: "I built it, but it didn't work when I tried it. Saying it more simply can help.", ask });
      }
      // Deleted meanwhile, or asked for something else.
      const now = data.get().entries.get(id);
      if (!now || now.deleted_at || askedOf(now) !== ask) return say(id, {});
      data.apply([{ t: "entry", id, set: { attrs: { html, before: old ?? null, ask: old ? [text(e, "ask"), ask].filter(Boolean).join(". ").slice(-4000) : ask, asked: null } }, at: data.now().toISOString() }]);
      say(id, {});
    } catch (x) {
      say(id, { problem: problemOf(x), ask });
    } finally {
      busy.delete(id);
    }
  }

  return {
    store,
    build,
    /** Whether something was asked for that nobody is building, and that hasn't failed already. */
    due(id: string): boolean {
      const ask = askedOf(data.get().entries.get(id)!);
      const s = store.getState()[id];
      return !!ask && !s?.stage && !(s?.problem && s.ask === ask);
    },
    /** Back to how it was before the last change. Its data stays. */
    back(id: string): void {
      const e = data.get().entries.get(id);
      const before = text(e, "before");
      if (e && before) data.apply([{ t: "entry", id, set: { attrs: { html: before, before: htmlOf(e) ?? null, asked: null } }, at: data.now().toISOString() }]);
      say(id, {});
    },
    /** Leaves it as it is. */
    forget(id: string): void {
      if (askedOf(data.get().entries.get(id)!)) data.apply([{ t: "entry", id, set: { attrs: { asked: null } }, at: data.now().toISOString() }]);
      say(id, {});
    },
  };
}
export type Tools = ReturnType<typeof createTools>;
