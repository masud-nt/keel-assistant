/**
 * Fills a LOCAL server with the fictional week the benchmark uses, plus some history, to try the app with.
 * Run with: npx tsx evals/seed.ts   (the server from `wrangler dev`, token "devtoken")
 */
import { addDays, idFromBytes, ID_LENGTH, zoneFor, type Entry, type Op } from "@pa/shared";
import { randomBytes } from "node:crypto";
import { baseWorld } from "./world";

const base = process.env.SEED_URL ?? "http://127.0.0.1:8787";
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) throw new Error("Sample data only goes to a server on this computer.");

const zone = zoneFor("Asia/Dhaka");
const today = zone.toLocal(new Date()).date;
const id = () => idFromBytes(randomBytes(ID_LENGTH));
const now = new Date().toISOString();

const { entries, links } = baseWorld();
const ops: Op[] = entries.map(({ id: eid, created_at, updated_at: _u, deleted_at: _d, ...set }: Entry) => ({ t: "entry", id: eid, set, at: created_at }));
ops.push(...links.map((l): Op => ({ t: "link", id: l.id, from: l.from, to: l.to, relation: l.relation, at: "2026-12-20T05:00:00.000Z" })));

// Four weeks of finished work, more on weekdays than at weekends.
const WORK = ["Reply to a supplier", "Fix an image upload", "Review the pull request", "Update the price list", "Call the courier", "Write release notes", "Check ad results", "Pay the hosting bill", "Send the weekly summary", "Test the payment flow"];
const VENTURES = ["northwind", "lumen", "shopc", "shopd", "greenleaf", "consulting"];
let n = 0;
for (let ago = 1; ago <= 40; ago++) {
  const day = addDays(today, -ago);
  for (let i = 0; i < [2, 4, 3, 5, 1, 0, 3][(ago * 3) % 7]; i++, n++) {
    const eid = id();
    const at = new Date(zone.toIso(day, `${String(10 + i).padStart(2, "0")}:20`)).toISOString();
    ops.push({ t: "entry", id: eid, set: { kind: "task", title: WORK[n % WORK.length], status: "done", due_at: zone.toIso(n % 5 ? day : addDays(day, -1), "18:00"), attrs: { done_at: at } }, at });
    ops.push({ t: "link", id: id(), from: eid, to: VENTURES[(n * 5 + ago) % VENTURES.length], relation: "part_of", at });
  }
}
ops.push({ t: "settings", set: { brief_time: "08:00", review_time: "20:30" }, at: now });

for (let i = 0; i < ops.length; i += 100) {
  const res = await fetch(`${base}/sync`, { method: "POST", headers: { authorization: "Bearer devtoken", "content-type": "application/json" }, body: JSON.stringify({ cursor: null, ops: ops.slice(i, i + 100), limit: 1 }) });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const { rejected } = (await res.json()) as { rejected: string[] };
  if (rejected.length) console.warn("refused:", rejected);
}
console.log(`${ops.length} changes sent to ${base}`);
