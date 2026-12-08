import { buildDaySchedule, briefOrReviewCalls, dueItems, sessionCalls, toMinutes, type SimCall } from "./schedule";

type Env = { TARGET_URL: string; TARGET_TOKEN: string; GATE_TZ: string };

function localNow(tz: string, d = new Date()): { date: string; hhmm: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hhmm: `${parts.hour}:${parts.minute}` };
}

async function call(env: Env, method: string, path: string, body?: unknown): Promise<{ status: number; ms: number; json: any }> {
  const t0 = Date.now();
  const res = await fetch(new URL(path, env.TARGET_URL), {
    method,
    headers: { Authorization: `Bearer ${env.TARGET_TOKEN}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const ms = Date.now() - t0;
  const json = res.status === 204 ? null : await res.json().catch(() => null);
  return { status: res.status, ms, json };
}

async function run(env: Env, calls: SimCall[], label: string, firstOfTick: { v: boolean }) {
  let lastId: string | undefined;
  for (const c of calls) {
    let r;
    if (c === "sync") r = await call(env, "GET", "/sync?limit=200");
    else if (c === "recall") r = await call(env, "POST", "/recall", { query: "what is due for project B this week", k: 8 });
    else if (c === "create") {
      r = await call(env, "POST", "/entries", { kind: "gate-sim", title: `sim ${new Date().toISOString()}`, body: "simulated capture", status: "open" });
      lastId = r.json?.id;
    } else {
      if (!lastId) continue;
      r = await call(env, "PATCH", `/entries/${lastId}`, { status: "done" });
    }
    console.log(JSON.stringify({ label, call: c, status: r.status, ms: r.ms, first_of_tick: firstOfTick.v }));
    firstOfTick.v = false;
  }
}

export default {
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    const tz = env.GATE_TZ || "UTC";
    const now = localNow(tz);
    const seed = Number(now.date.replace(/-/g, ""));
    const due = dueItems(buildDaySchedule({ tz, seed }), toMinutes(now.hhmm));
    const first = { v: true };
    for (const item of due) {
      const calls = item.kind === "session" ? sessionCalls(item.index ?? 0) : briefOrReviewCalls();
      await run(env, calls, `${now.date} ${item.at} ${item.kind}`, first);
    }
  },
};
