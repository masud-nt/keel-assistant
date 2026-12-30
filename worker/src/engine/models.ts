import type { Prompt } from "./prompt";
import type { CallModel, ModelEvent, Usage } from "./run";

type Spec = {
  /** Neurons per million tokens, from the Workers AI pricing page (30 Dec 2026). */
  in: number;
  out: number;
  vision?: boolean;
  /** Extra input: mostly how to turn thinking off or down, which is what makes replies fast. */
  params?: Record<string, unknown>;
};

const noThinking = { chat_template_kwargs: { enable_thinking: false } };

export const MODELS: Record<string, Spec> = {
  "@cf/google/gemma-4-26b-a4b-it": { in: 9091, out: 27273, vision: true, params: noThinking },
  "@cf/zai-org/glm-4.7-flash": { in: 5500, out: 36400, params: noThinking },
  "@cf/openai/gpt-oss-120b": { in: 31818, out: 68182, params: { reasoning_effort: "low" } },
  "@cf/openai/gpt-oss-20b": { in: 18182, out: 27273, params: { reasoning_effort: "low" } },
  "@cf/daily-co/phonellm-mini-alpha-2": { in: 5455, out: 21818 },
  "@cf/mistralai/mistral-small-3.1-24b-instruct": { in: 31876, out: 50488, vision: true },
  "@cf/meta/llama-4-scout-17b-16e-instruct": { in: 24545, out: 77273, vision: true },
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": { in: 26668, out: 204805 },
  "@cf/qwen/qwen3.8-27b": { in: 40909, out: 290909, params: noThinking },
};

export function neurons(model: string, u: Usage): number | undefined {
  const m = MODELS[model];
  return m && (u.in * m.in + u.out * m.out) / 1_000_000;
}

export const canSee = (model: string): boolean => !!MODELS[model]?.vision;

/** Calls Workers AI and streams the answer. `params` overrides the model's own (used by the evals). */
export function callWorkersAi(ai: Ai, opts: { /** How long to wait for the first word before the next model gets its turn. */ firstTokenMs?: number; params?: Record<string, unknown> } = {}): CallModel {
  return async function* (model, prompt, { maxTokens }) {
    const started = Date.now();
    const limit = opts.firstTokenMs ?? (prompt.images.length ? 15_000 : 6_000);
    const input = {
      messages: [
        { role: "system", content: prompt.system },
        { role: "user", content: userContent(prompt, canSee(model)) },
      ],
      stream: true,
      max_tokens: maxTokens,
      temperature: 0,
      ...(MODELS[model]?.params ?? {}),
      ...opts.params,
    };
    const body = (await inTime((ai as any).run(model, input, { extraHeaders: { "x-session-affinity": "keel" } }), limit)) as ReadableStream<Uint8Array>;
    const events = readModelStream(body)[Symbol.asyncIterator]();
    let answering = false;
    try {
      for (;;) {
        const left = limit - (Date.now() - started);
        const next = answering ? await events.next() : await inTime(events.next(), Math.max(1, left));
        if (next.done) return;
        answering = true;
        yield next.value;
      }
    } finally {
      if (!answering) await body.cancel().catch(() => {});
    }
  };
}

function userContent(p: Prompt, vision: boolean): unknown {
  if (!p.images.length || !vision) return p.user;
  return [{ type: "text", text: p.user }, ...p.images.map((url) => ({ type: "image_url", image_url: { url } }))];
}

async function inTime<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout: the model didn't start answering")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** The standard has a second argument here, and so does the runtime. Its types don't. */
type Reader = { read(view: Uint8Array, opts: { min: number }): Promise<{ done: boolean; value?: Uint8Array }>; releaseLock(): void };

const READ_BYTES = 16_384;
/** About six words. Every word comes in 400 bytes of JSON. */
const EAGER_BYTES = 2400;
/** About five words, or a tenth of a second. */
const BATCH_BYTES = 2000;

/**
 * Reads the server-sent events of a Workers AI answer, in either of the two shapes its models use.
 * The first words are passed on as they come. After that it waits for a few at a time: waking up is most of what a word
 * costs, and a long answer would otherwise take several times the computing time a request may use.
 */
export async function* readModelStream(body: ReadableStream<Uint8Array>): AsyncGenerator<ModelEvent> {
  const reader = body.getReader({ mode: "byob" }) as unknown as Reader;
  const decoder = new TextDecoder();
  let buffer = "";
  let seen = 0;
  let space: ArrayBufferLike = new ArrayBuffer(READ_BYTES);
  try {
    for (;;) {
      const { done, value } = await reader.read(new Uint8Array(space), { min: seen < EAGER_BYTES ? 1 : BATCH_BYTES });
      seen += value?.byteLength ?? 0;
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = done ? "" : lines.pop()!;
      let text = "";
      let usage: Usage | undefined;
      for (const line of lines) {
        const ev = readLine(line);
        if (ev?.text) text += ev.text;
        if (ev?.usage) usage = ev.usage;
      }
      if (text) yield { text };
      if (usage) yield { usage };
      if (done) return;
      if (value) space = value.buffer;
    }
  } finally {
    reader.releaseLock();
  }
}

function readLine(line: string): { text?: string; usage?: Usage } | undefined {
  if (!line.startsWith("data:")) return;
  const data = line.slice(5).trim();
  if (!data || data === "[DONE]") return;
  let j: any;
  try {
    j = JSON.parse(data);
  } catch {
    return;
  }
  const error = j.errors?.[0]?.message ?? j.error?.message ?? (typeof j.error === "string" ? j.error : undefined);
  if (error) throw new Error(error);
  const text = j.choices?.[0]?.delta?.content ?? j.response ?? (j.type === "response.output_text.delta" ? j.delta : undefined);
  const u = j.usage ?? j.response?.usage;
  const [tokensIn, tokensOut] = [u?.prompt_tokens ?? u?.input_tokens, u?.completion_tokens ?? u?.output_tokens];
  return {
    ...(typeof text === "string" ? { text } : {}),
    ...(typeof tokensIn === "number" && typeof tokensOut === "number" && tokensIn + tokensOut > 0 ? { usage: { in: tokensIn, out: tokensOut } } : {}),
  };
}
