import type { Action, ChatRequest, ContextItem, Mode, StreamEvent } from "@pa/shared";
import { readAction } from "./actions";
import { withoutClaims } from "./claims";
import { createOutputParser, type Piece } from "./parse";
import { buildPrompt, type Prompt } from "./prompt";

export type Usage = { in: number; out: number };
export type ModelEvent = { text: string } | { usage: Usage };
export type CallModel = (model: string, prompt: Prompt, opts: { maxTokens: number }) => AsyncIterable<ModelEvent>;

/** What each job may do. Anything else a model writes is ignored. */
const ALLOWED: Record<Mode, ReadonlySet<Action["do"]>> = {
  chat: new Set(["add", "edit", "done", "drop", "delete", "tick", "tool", "photo", "settings", "show"]),
  brief: new Set(["top"]),
  plan: new Set(["suggest"]),
  steps: new Set(["step"]),
  catchup: new Set(["show"]),
};
const MAX_TOKENS: Record<Mode, number> = { chat: 3000, brief: 400, plan: 1200, steps: 400, catchup: 600 };

const TOO_MUCH = "That was more than fits in one answer, so I stopped after what you see here. Tell me the rest again.";
const NO_ANSWER = "I couldn't put an answer together for that. Try saying it another way.";

export type AnswerDeps = {
  /** Models to try, best first. */
  models: string[];
  call: CallModel;
  /** Photos of the message, as data URLs. */
  images?: string[];
  /** Memories found by meaning, added to the ones the phone sent. */
  extra?: ContextItem[];
};

const CHANGES: ReadonlySet<Action["do"]> = new Set(["add", "edit", "done", "drop", "delete", "tick", "tool", "settings"]);

/** Answers one request as a stream of actions and text. It reads and writes no data: the phone applies the actions. */
export async function* answer(req: ChatRequest, deps: AnswerDeps): AsyncGenerator<StreamEvent> {
  const started = Date.now();
  const known = new Set(req.context.items.map((i) => i.id));
  const items = [...req.context.items, ...(deps.extra ?? []).filter((i) => !known.has(i.id))];
  const refs = items.map((i) => i.id);
  const prompt = buildPrompt({ ...req, context: { ...req.context, items } }, deps.images ?? []);

  let failure: unknown;
  for (const model of deps.models) {
    const maxTokens = MAX_TOKENS[req.mode];
    let usage: Usage | undefined;
    let said = false;
    let words = "";
    try {
      const parser = createOutputParser();
      const claims = withoutClaims();
      let acted = false;
      const checked = (events: StreamEvent[]): StreamEvent[] =>
        events.flatMap((e) => {
          if (e.e === "action" && CHANGES.has(e.action.do)) acted = true;
          if (e.e !== "text" || !acted) return [e];
          const d = claims.push(e.d);
          return d ? [{ e: "text", d }] : [];
        });
      for await (const ev of deps.call(model, prompt, { maxTokens })) {
        if ("usage" in ev) usage = ev.usage;
        else
          for (const out of checked(toEvents(parser.push(ev.text), refs, req.mode))) {
            said = true;
            if (out.e === "text") words += out.d;
            yield out;
          }
      }
      const stopped = !!usage && usage.out >= maxTokens;
      const rest = checked(toEvents(parser.end(stopped), refs, req.mode));
      const held = claims.end();
      for (const out of held ? [...rest, { e: "text", d: held } as StreamEvent] : rest) {
        said = true;
        if (out.e === "text") words += out.d;
        yield out;
      }
      if (stopped && words && !parser.cut) yield { e: "text", d: "…" };
      else if (stopped && req.mode === "chat") {
        said = true;
        yield { e: "text", d: `${words ? "\n\n" : ""}${TOO_MUCH}` };
      }
    } catch (e) {
      console.warn("model failed", model, e instanceof Error ? e.message : e);
      failure = e;
      // Part of an answer is already on screen: starting over with another model would mix the two.
      if (said) {
        yield { e: "error", code: errorCode(e) };
        return;
      }
      continue;
    }
    if (said) {
      yield { e: "done", model, ms: Date.now() - started, ...(usage ? { tokens: usage } : {}) };
      return;
    }
    failure = undefined;
  }

  if (failure) {
    yield { e: "error", code: errorCode(failure) };
    return;
  }
  yield { e: "text", d: NO_ANSWER };
  yield { e: "done", model: deps.models[deps.models.length - 1], ms: Date.now() - started };
}

function toEvents(pieces: Piece[], refs: string[], mode: Mode): StreamEvent[] {
  const out: StreamEvent[] = [];
  for (const p of pieces) {
    if ("text" in p) out.push({ e: "text", d: p.text });
    else if ("html" in p) {
      if (ALLOWED[mode].has("show")) out.push({ e: "action", action: { do: "show", block: { type: "html", html: p.html } } });
    } else {
      for (const action of mode === "steps" ? readStep(p.json) : readAction(p.json, refs)) if (ALLOWED[mode].has(action.do)) out.push({ e: "action", action });
    }
  }
  return out;
}

/** Models like to put the step's own verb in "do". Whatever has a title is a step here. */
function readStep(raw: unknown): Action[] {
  const { step, title } = (raw ?? {}) as { step?: unknown; title?: unknown };
  const text = [title, step].find((x): x is string => typeof x === "string" && !!x.trim());
  return text ? [{ do: "step", title: text.trim() }] : [];
}

export function errorCode(e: unknown): "quota" | "unavailable" {
  return /\b4006\b|daily free allocation|neurons/i.test(e instanceof Error ? e.message : String(e)) ? "quota" : "unavailable";
}
