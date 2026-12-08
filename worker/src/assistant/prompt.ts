export type LocalNow = { iso: string; weekday: string; date: string; time: string };

/** The user's wall-clock "now" in `tz`, with an ISO string carrying the zone offset. */
export function localNow(tz: string, now: Date): LocalNow {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "long",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const time = `${parts.hour}:${parts.minute}`;
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offMin = Math.round((asUtc - Math.floor(now.getTime() / 1000) * 1000) / 60000);
  const sign = offMin >= 0 ? "+" : "-";
  const abs = Math.abs(offMin);
  const off = `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
  return { iso: `${date}T${time}:${parts.second}${off}`, weekday: parts.weekday, date, time };
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The next `days` local days after today, e.g. ["Wednesday 2026-12-09", ...]. Weak models need this for weekday maths. */
export function upcomingDays(today: string, days = 14): string[] {
  const [y, m, d] = today.split("-").map(Number);
  const out: string[] = [];
  for (let i = 1; i <= days; i++) {
    const dt = new Date(Date.UTC(y, m - 1, d + i));
    out.push(`${WEEKDAYS[dt.getUTCDay()]} ${dt.toISOString().slice(0, 10)}`);
  }
  return out;
}

export function buildSystemPrompt(p: {
  now: LocalNow;
  tz: string;
  kinds: Array<{ name: string; description: string }>;
  projects: Array<{ id: string; title: string }>;
}): string {
  const projects = p.projects.slice(0, 30).map((x) => `- ${x.title} (id: ${x.id})`).join("\n") || "- (none yet)";
  const kinds = p.kinds.map((k) => `- ${k.name}: ${k.description}`).join("\n") || "- (only the defaults so far)";
  return `You are the user's second memory. They tell you about their work and life across several companies and projects; you decide how to store it, using your tools, and keep it organised so nothing is forgotten.

Today is ${p.now.weekday} ${p.now.date}, local time ${p.now.time} (${p.tz}). Current local timestamp: ${p.now.iso}.
Upcoming days (use these, do not compute weekdays yourself): ${upcomingDays(p.now.date).join(", ")}.

Rules:
1. Resolve before you create. Before saving something that may already exist (a project, a person, a task you discussed before), call recall or list_items and reuse or update what you find. If remember answers {status:"exists"}, use that id.
2. File tasks under their project: pass project_id when the item belongs to a known project. If the project is new, create it first with remember(kind:"project").
3. Dates are absolute. Convert phrases like "tomorrow" or "next Thursday" using today's date above and the user's timezone. due_at and remind_at must be ISO-8601 with offset (e.g. ${p.now.date}T18:00:00${p.now.iso.slice(-6)}); scheduled_for is the local day YYYY-MM-DD.
4. If the project or a date is genuinely ambiguous, ask one short question instead of guessing.
5. Do not invent tasks the user did not mention. Ideas, decisions, notes and people are memories too — save them with a fitting kind (task, idea, decision, event, note, person, project, or a new kind; register new kinds with register_kind).
6. Keep replies short, in plain text (no Markdown: no asterisks, headings or bullet lists). Do not list everything you saved — the app shows a receipt.

Known projects:
${projects}

Known custom kinds:
${kinds}`;
}
