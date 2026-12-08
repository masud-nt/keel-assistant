// Runs every fixture against a local `wrangler dev` (ALLOW_DEV_OVERRIDES=1) for each model and scores the result.
// Usage: pnpm --filter evals start -- --base http://127.0.0.1:8787 --models a,b,c [--token devtoken] [--only 02,05]
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { scoreRun, type Fixture, type State } from "./score";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (k: string, d?: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const base = arg("base", "http://127.0.0.1:8787")!;
const token = arg("token", process.env.EVAL_TOKEN ?? "devtoken")!;
const models = arg("models", "@cf/zai-org/glm-4.7-flash")!.split(",");
const only = arg("only")?.split(",");

const fixtures: Fixture[] = readdirSync(join(here, "fixtures"))
  .filter((f) => f.endsWith(".json") && (!only || only.some((o) => f.startsWith(o))))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(here, "fixtures", f), "utf8")));

async function call(method: string, path: string, headers: Record<string, string>, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

type Row = { model: string; fixture: string; score: number; matched: string; dup: number; extra: number; ms: number; queued: boolean; replies: string[] };
const rows: Row[] = [];
const stamp = Date.now();

outer: for (const model of models) {
  for (const fx of fixtures) {
    const owner = `eval-${model.replace(/[^a-z0-9]+/gi, "_")}-${fx.name}-${stamp}`;
    const h = { "X-Owner": owner, "X-Model": model, "X-Now": fx.now };
    await call("PUT", "/settings", h, { tz: fx.tz });
    const t0 = Date.now();
    const replies: string[] = [];
    let queued = false;
    for (const m of fx.messages) {
      const r = await call("POST", "/chat", h, { text: m });
      if (r.status === 202) {
        queued = true;
        break;
      }
      if (r.status !== 200) throw new Error(`${model} ${fx.name}: /chat ${r.status} ${JSON.stringify(r.json)}`);
      replies.push(`${r.json.reply} [${r.json.receipt?.summary ?? ""}]`);
    }
    const ms = Date.now() - t0;
    const state: State = { entries: [], links: [] };
    let cursor: string | null = null;
    for (;;) {
      const r = await call("GET", `/sync?limit=500${cursor ? `&cursor=${cursor}` : ""}`, h);
      state.entries.push(...r.json.entries);
      state.links.push(...r.json.links);
      cursor = r.json.next;
      if (!r.json.hasMore) break;
    }
    const s = scoreRun(fx, state);
    rows.push({ model, fixture: fx.name, score: s.score, matched: `${s.matched}/${s.total}`, dup: s.duplicateProjects, extra: s.extraEntries, ms, queued, replies });
    console.log(`${model}  ${fx.name}  score=${s.score.toFixed(2)}  matched=${s.matched}/${s.total}  dup=${s.duplicateProjects}  extra=${s.extraEntries}  ${ms}ms${queued ? "  QUEUED (quota?)" : ""}`);
    if (queued) {
      console.log("Stopping: /chat returned 202 (daily Workers AI allowance likely spent). Resume after 00:00 UTC.");
      break outer;
    }
  }
}

console.log("\nSummary");
for (const model of models) {
  const r = rows.filter((x) => x.model === model);
  if (!r.length) continue;
  const mean = r.reduce((a, b) => a + b.score, 0) / r.length;
  const ms = r.reduce((a, b) => a + b.ms, 0);
  console.log(`${model}: mean ${mean.toFixed(3)} over ${r.length} fixtures, total ${ms}ms`);
}
mkdirSync(join(here, "results"), { recursive: true });
const out = join(here, "results", `${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
writeFileSync(out, JSON.stringify(rows, null, 2));
console.log(`\nDetails: ${out}`);
