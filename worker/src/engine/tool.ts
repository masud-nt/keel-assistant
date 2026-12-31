import type { CallModel } from "./run";

/*
 * Small tools that a model writes: a bill splitter, an interval timer. The phone runs them in a closed box (see
 * mobile/src/tool/page.ts), so what is written here can't reach anything but what `keel` offers.
 */
const SYSTEM = `You write one small tool for Keel, a phone app. Answer with a single \`\`\`html block and nothing else: the inside of <body>, with one <style> and one <script>.

THE BOX IT RUNS IN
- A web view 320px wide. No internet, no libraries, no images from addresses, no localStorage, no alert, confirm or prompt.
- It is closed and opened again all the time, for hours or days. Everything must go on as if it had stayed open.

WHAT KEEL GIVES YOU
const s = await keel.open({...})   your data. The first time it saves and returns what you put in; later it returns what was saved. Always start with this
keel.save(s)                       after every change to s
keel.every(1, draw)                calls draw now and then every second
keel.left(time)                    whole seconds until a time, never below 0
keel.days(time)                    whole days since a time
keel.clock(seconds)                "6:00"
keel.alarm(seconds, "title")       rings the phone then, even when the tool is closed. A new one replaces the old one
keel.clearAlarm()
keel.put("id", html)               shows text or HTML in the element with that id
keel.tap("id", fn)                 runs fn when it is tapped, then calls draw again
keel.value("id")                   what was typed there. keel.value("id", "") empties the field
await keel.ask("question")         a short answer from the assistant, only after a tap. It knows nothing but the question
Use these instead of document.getElementById or element names. Keep moments in s (Date.now(), or when it ends), never how many seconds are left. Read the old value before you change it. Something with several phases works out its phase from the time since it began, so it is right after a day closed. draw() works everything out from s and the clock. For buttons in a list made with keel.put, give each its own id and call keel.tap after keel.put.

HOW IT LOOKS
Plain and calm. Colours only from var(--ink), var(--ink2), var(--line), var(--surface), var(--accent). One large number or fact on top, labels in small text, buttons at least 44px high. Numbers they gave are already filled in. No title that repeats the request, no emoji.

Write short, complete code that works at once. If they said it has already begun, or it counts from now on, put the moment in keel.open so it runs from the first second.

EXAMPLE, for "tea is steeping, 3 minutes"
\`\`\`html
<style>.n{font-size:64px;text-align:center}.b{width:100%;height:48px;border:1px solid var(--line);background:none;color:var(--ink);border-radius:12px;font-size:16px}</style>
<div class="n" id="n"></div><button class="b" id="again">Start again</button>
<script>(async () => {
  const s = await keel.open({ end: Date.now() + 180000, set: false });
  const start = () => { s.end = Date.now() + 180000; s.set = true; keel.save(s); keel.alarm(180, "Tea is ready"); };
  if (!s.set) start();
  const draw = () => { const t = keel.left(s.end); keel.put("n", t ? keel.clock(t) : "Ready"); };
  keel.tap("again", start);
  keel.every(1, draw);
})();</script>
\`\`\``;

const ANSWER = "Answer in at most three short sentences, in plain text. If you can't know it, say so.";

export type ToolRequest = { ask: string; /** The tool as it is, to change it. */ html?: string; /** What went wrong when Keel tried it. */ problems?: string[] };

export function toolPrompt(r: ToolRequest): { system: string; user: string; images: string[] } {
  const parts = [r.html ? `THE TOOL AS IT IS\n\`\`\`html\n${r.html}\n\`\`\`` : "", r.problems?.length ? `Keel tried it and it doesn't work:\n${r.problems.map((p) => `- ${p}`).join("\n")}\nWrite the whole tool again, corrected. It is for: ${r.ask}` : r.html ? `CHANGE THIS, keep the rest and the shape of its data:\n${r.ask}\nAnswer with the whole tool.` : r.ask];
  return { system: SYSTEM, user: parts.filter(Boolean).join("\n\n"), images: [] };
}

const MAX_HTML = 30_000;
/** The page in a model's answer, or nothing when it broke off or has no script. */
export function readTool(text: string): string | undefined {
  const m = /```(?:html)?\s*\n([\s\S]*?)```/.exec(text) ?? /^\s*(<[\s\S]*<\/script>\s*)$/.exec(text);
  const html = m?.[1].trim();
  return html && html.length <= MAX_HTML && /<script[\s>]/i.test(html) && /<\/script>/i.test(html) ? html : undefined;
}

async function whole(call: CallModel, model: string, prompt: ReturnType<typeof toolPrompt>, maxTokens: number): Promise<string> {
  let text = "";
  for await (const e of call(model, prompt, { maxTokens })) if ("text" in e) text += e.text;
  return text;
}

/** Tries the models in turn until one writes something complete. */
export async function writeTool(r: ToolRequest, models: string[], call: CallModel): Promise<{ html: string; model: string } | undefined> {
  let failure: unknown;
  // Whoever wrote what doesn't work gets no second try. The next model does.
  for (const model of r.problems?.length ? [...models.slice(1), ...models.slice(0, 1)] : models) {
    try {
      const html = readTool(await whole(call, model, toolPrompt(r), 4000));
      if (html) return { html, model };
      failure = undefined;
    } catch (e) {
      console.warn("tool model failed", model, e instanceof Error ? e.message : e);
      failure = e;
    }
  }
  if (failure) throw failure;
  return undefined;
}

export const answerTool = async (question: string, model: string, call: CallModel): Promise<string> => (await whole(call, model, { system: ANSWER, user: question, images: [] }, 200)).trim();
