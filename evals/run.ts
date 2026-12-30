/**
 * Runs the cases against real models through the local server and prints a table.
 *   pnpm start -- --models m1,m2 [--cases quick|all|"name,name"] [--params '{"temperature":0}'] [--parallel 4] [--show]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createEventReader, type StreamEvent } from "@pa/shared";
import { neurons } from "../worker/src/engine/models";
import { CASES, QUICK } from "./cases";
import { outcome, requestFor, type Case } from "./world";

const arg = (name: string, fallback = "") => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : (process.argv[i + 1] ?? "");
};
const BASE = arg("url", "http://127.0.0.1:8787");
const models = arg("models").split(",").filter(Boolean);
const pick = arg("cases", "all");
const cases = pick === "all" ? CASES : CASES.filter((c) => (pick === "quick" ? QUICK : pick.split(",")).includes(c.name));
const params = arg("params");
const parallel = Number(arg("parallel", "4"));
const show = process.argv.includes("--show");

type Result = { case: string; score: number; failed: string[]; first: number; words?: number; total: number; tokens?: { in: number; out: number }; neurons: number; reply: string; actions: unknown[]; error?: string };

async function runCase(model: string, c: Case): Promise<Result> {
  const { request } = requestFor(c);
  const started = performance.now();
  const events: StreamEvent[] = [];
  let first = 0;
  let words: number | undefined;
  try {
    const res = await fetch(`${BASE}/chat`, {
      method: "POST",
      headers: { Authorization: "Bearer devtoken", "Content-Type": "application/json", "X-Model": model, ...(params ? { "X-Params": params } : {}) },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${await res.text()}`);
    const reader = createEventReader((e) => {
      first ||= performance.now() - started;
      if (e.e === "text") words ??= performance.now() - started;
      events.push(e);
    });
    const decoder = new TextDecoder();
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) reader.push(decoder.decode(chunk, { stream: true }));
    reader.end();
  } catch (e) {
    events.push({ e: "error", code: "internal" });
    if (show) console.error(c.name, e);
  }
  const total = performance.now() - started;
  const done = events.find((e) => e.e === "done") as Extract<StreamEvent, { e: "done" }> | undefined;
  const error = events.find((e) => e.e === "error") as Extract<StreamEvent, { e: "error" }> | undefined;
  const o = outcome(c, events);
  const checks = error ? { answered: false } : c.check(o);
  const failed = Object.keys(checks).filter((k) => !(checks as Record<string, boolean>)[k]);
  return {
    case: c.name,
    score: 1 - failed.length / Object.keys(checks).length,
    failed,
    first,
    words,
    total,
    tokens: done?.tokens,
    neurons: (done?.tokens && neurons(model, done.tokens)) || 0,
    reply: o.reply,
    actions: o.actions,
    error: error?.code,
  };
}

async function runModel(model: string): Promise<Result[]> {
  const queue = [...cases];
  const results: Result[] = [];
  await Promise.all(
    Array.from({ length: Math.min(parallel, queue.length) }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) results.push(await runCase(model, c));
    }),
  );
  return results.sort((a, b) => cases.findIndex((c) => c.name === a.case) - cases.findIndex((c) => c.name === b.case));
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const p90 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * 0.9))] ?? 0;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
const s = (ms: number) => (ms / 1000).toFixed(1).padStart(5);

const all = await Promise.all(models.map(async (m) => [m, await runModel(m)] as const));
console.log("\nmodel".padEnd(46), "score  perfect  first  p90   total  p90   tokens in/out  neurons  errors");
for (const [m, r] of all) {
  const ok = r.filter((x) => !x.error);
  console.log(
    m.padEnd(45),
    mean(r.map((x) => x.score)).toFixed(3),
    `${r.filter((x) => x.score === 1).length}/${r.length}`.padStart(7),
    s(median(ok.map((x) => x.first))), s(p90(ok.map((x) => x.first))),
    s(median(ok.map((x) => x.total))), s(p90(ok.map((x) => x.total))),
    `${Math.round(mean(ok.map((x) => x.tokens?.in ?? 0)))}/${Math.round(mean(ok.map((x) => x.tokens?.out ?? 0)))}`.padStart(13),
    mean(ok.map((x) => x.neurons)).toFixed(1).padStart(8),
    String(r.length - ok.length).padStart(5),
  );
}
for (const [m, r] of all) {
  const bad = r.filter((x) => x.failed.length);
  if (bad.length) console.log(`\n${m}`);
  for (const x of bad) {
    console.log(`  ${x.case}: ${x.error ?? x.failed.join(", ")}`);
    if (show) console.log(`     ${JSON.stringify(x.actions)}\n     "${x.reply.replace(/\n/g, " / ")}"`);
  }
}
console.log(`\nneurons used: ${Math.round(all.flatMap(([, r]) => r).reduce((a, x) => a + x.neurons, 0))}`);
mkdirSync("results", { recursive: true });
const file = `results/${new Date().toISOString().replace(/[:.]/g, "-")}${arg("tag") && `-${arg("tag")}`}.json`;
writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), params, results: Object.fromEntries(all) }, null, 1));
console.log(file);
process.exit(0);
