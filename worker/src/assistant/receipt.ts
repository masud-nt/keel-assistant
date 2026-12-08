import type { Change } from "@pa/shared";

/** Deterministic one-line summary of what a message changed. Built from recorded changes, never model text. */
export function formatReceipt(changes: Change[], tz: string): string {
  const parts: string[] = [];

  const groups = new Map<string, { kind: string; project?: string; n: number }>();
  for (const c of changes) {
    if (c.op !== "created") continue;
    const kind = c.kind ?? "item";
    const k = `${kind}\u0000${c.project ?? ""}`;
    const g = groups.get(k) ?? { kind, project: c.project, n: 0 };
    g.n++;
    groups.set(k, g);
  }
  if (groups.size) {
    const items = [...groups.values()].map((g) => `${g.n} ${g.n === 1 ? g.kind : `${g.kind}s`}${g.project ? ` → ${g.project}` : ""}`);
    parts.push(`Saved: ${items.join(" · ")}`);
  }

  const count = (op: Change["op"]) => changes.filter((c) => c.op === op).length;
  const updated = count("updated") + count("rescheduled");
  if (updated) parts.push(`updated ${updated}`);
  const done = count("completed");
  if (done) parts.push(`done ${done}`);

  for (const c of changes) {
    if (c.op !== "reminder_set") continue;
    const at = c.details?.remind_at;
    if (typeof at === "string") parts.push(`reminder ${localWhen(at, tz)}`);
  }

  return parts.join(" · ");
}

function localWhen(isoStr: string, tz: string): string {
  const d = new Date(isoStr);
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.hour}:${p.minute}`;
}
