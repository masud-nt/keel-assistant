import { addDays, dayDiff, dayOf, isClosed, priorityRank, timeOf, weekdayOf, type Change, type Entry, type EntrySet, type Zone, fieldLabel, fieldsOf, trackerOf, TRACKERS, trackState } from "@pa/shared";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

let hours: "12" | "24" = prefers24() ? "24" : "12";
export const setClock = (h: "12" | "24") => void (hours = h);
function prefers24(): boolean {
  try {
    return new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12 === false;
  } catch {
    return false;
  }
}

/** "17:00" as the phone's owner reads it: "5 pm" or "17:00". */
export function clock(time: string): string {
  if (hours === "24") return time;
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

/** "31 Dec", with the year when it isn't this one. */
export function shortDate(day: string, today: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const near = Math.abs(dayDiff(today, day)) < 300;
  return `${d} ${MONTHS[m - 1]}${near ? "" : ` ${y}`}`;
}

/** The shortest clear name for a day: "Today", "Friday", "6 Jan". */
export function dayName(day: string, today: string): string {
  const diff = dayDiff(today, day);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  if (diff > 1 && diff < 7) return weekdayOf(day);
  return shortDate(day, today);
}

/** For headings: "Today", "Tomorrow", "Wed 6 Jan". */
export function dayTitle(day: string, today: string): string {
  const diff = dayDiff(today, day);
  return diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : `${weekdayOf(day).slice(0, 3)} ${shortDate(day, today)}`;
}

const low = (s: string) => (/^(Today|Tomorrow|Yesterday)/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** An instant as "Friday, 5 pm". The time is left out when it only means "by the end of the day". */
export function whenLabel(iso: string, today: string, zone: Zone): string {
  const { date, time } = zone.toLocal(iso);
  return time === "23:59" ? dayName(date, today) : `${dayName(date, today)}, ${clock(time)}`;
}

/** How far away an instant is: "in 45 min", "20 min ago". */
export function inWords(iso: string, now: Date): string {
  const min = Math.round((Date.parse(iso) - now.getTime()) / 60_000);
  const abs = Math.abs(min);
  if (abs < 1) return "now";
  const span = abs < 60 ? `${abs} min` : abs < 1440 ? `${Math.floor(abs / 60)} h${min > 0 && abs % 60 ? ` ${abs % 60}` : ""}` : `${Math.round(abs / 1440)} days`;
  return min > 0 ? `in ${span}` : `${span} ago`;
}

/** "2 h 15 min". */
export function hoursAndMinutes(min: number): string {
  const [h, m] = [Math.floor(min / 60), min % 60];
  return [h && `${h} h`, (m || !h) && `${m} min`].filter(Boolean).join(" ");
}

/** Why something is next, and whether that needs attention right now. */
export function nextReason(e: Entry, now: Date, zone: Zone): { text: string; hot: boolean } {
  const rank = priorityRank(e);
  const minutes = e.due_at && timeOf(e, zone) ? Math.round((Date.parse(e.due_at) - now.getTime()) / 60_000) : undefined;
  if (minutes !== undefined && minutes <= 90) {
    const event = e.kind === "event";
    const words = inWords(e.due_at!, now);
    const text = minutes < 0 ? `${event ? "Started" : "Was due"} ${words}` : `${event ? "Starts" : "Due"} ${words}`;
    return { text, hot: rank === 0 || minutes <= 15 };
  }
  return { text: rank === 0 ? "Urgent" : rank === 1 ? "Most important" : "Next", hot: rank === 0 };
}

/** What to print next to an item, given that lists already group by day. */
export function dueLabel(e: Entry, today: string, zone: Zone): { text: string; late: boolean } | undefined {
  const day = dayOf(e, zone);
  if (!day) return undefined;
  if (!isClosed(e) && e.kind !== "event" && day < today) {
    const n = dayDiff(day, today);
    return { text: n === 1 ? "1 day late" : `${n} days late`, late: true };
  }
  if (e.due_at) {
    const due = zone.toLocal(e.due_at);
    if (e.scheduled_for && e.scheduled_for !== due.date) {
      return { text: e.scheduled_for === today ? `due ${low(dayName(due.date, today))}` : dayName(e.scheduled_for, today), late: due.date < today };
    }
    if (due.date === today) return due.time === "23:59" ? undefined : { text: clock(due.time), late: false };
    return { text: whenLabel(e.due_at, today, zone), late: false };
  }
  if (e.remind_at) {
    const r = zone.toLocal(e.remind_at);
    if (r.date === day) return { text: day === today ? clock(r.time) : whenLabel(e.remind_at, today, zone), late: false };
  }
  return day === today ? undefined : { text: dayName(day, today), late: false };
}

const KINDS: Record<string, string> = { image: "Photo", preference: "How you like things", tool: "Mini-app" };
export const kindName = (kind: string): string => KINDS[kind] ?? kind[0].toUpperCase() + kind.slice(1).replace(/-/g, " ");
const PLURALS: Record<string, string> = { person: "People", preference: "Preferences", image: "Photos", discussion: "Discussions", type: "Own types", tool: "Mini-apps", habit: "Habits" };
export const kindPlural = (kind: string): string => PLURALS[kind] ?? `${kindName(kind)}s`;

export const repeatLabel = (rule: unknown): string | undefined => {
  if (typeof rule !== "string") return undefined;
  const [name, arg] = rule.split(":");
  if (name === "daily") return "Every day";
  if (name === "weekdays") return "Weekdays";
  if (name === "yearly") return "Every year";
  if (name === "monthly") return `Monthly on the ${ordinal(Number(arg))}`;
  if (name === "weekly" && arg) return `Every ${arg.split(",").map((d) => d[0].toUpperCase() + d.slice(1)).join(", ")}`;
  return undefined;
};
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

export type ChangeLine = { mark: "add" | "done" | "move" | "remind" | "edit" | "remove"; title: string; detail: string };

/** One line of a receipt. */
export function changeLine(c: Change, today: string, zone: Zone, entry?: Entry, now = new Date()): ChangeLine {
  const line = describeChange(c, today, zone, entry, now);
  const said = c.unread?.track ?? c.unread?.remind ?? c.unread?.due ?? c.unread?.day;
  if (!said) return line;
  const missing = `no ${c.unread?.track !== undefined ? "tracking" : c.unread?.remind ? "reminder" : "date"}, “${said}” wasn't clear`;
  return { ...line, detail: line.detail ? `${line.detail} · ${missing}` : missing[0].toUpperCase() + missing.slice(1) };
}

function describeChange(c: Change, today: string, zone: Zone, entry: Entry | undefined, now: Date): ChangeLine {
  const title = c.title ?? "Untitled";
  const set: EntrySet = c.after ?? {};
  switch (c.op) {
    case "created": {
      const what = `${entry?.status === "waiting" ? "Waiting" : kindName(c.kind ?? "note")}${c.project ? ` in ${c.project}` : ""}`;
      const day = entry?.due_at ? zone.toLocal(entry.due_at).date : (entry?.scheduled_for ?? undefined);
      const when = entry?.due_at ? whenLabel(entry.due_at, today, zone) : day && dayName(day, today);
      const bell = entry?.remind_at && zone.toLocal(entry.remind_at);
      const reminder = bell && `reminder ${bell.date === day ? clock(bell.time) : low(whenLabel(entry!.remind_at!, today, zone))}`;
      const brief = entry?.attrs?.brief === true && "in every morning brief";
      const own = entry ? fieldsOf(entry).map((f) => `${f.label}: ${f.value}`).join(", ") : "";
      const state = entry && trackerOf(entry) !== "timer" ? trackState(entry, now, zone) : undefined;
      return { mark: "add", title, detail: [what, when, reminder, brief, own, state].filter(Boolean).join(" · ") };
    }
    case "setting": {
      const time = c.settings?.after.brief_time ?? c.settings?.after.review_time;
      return { mark: "edit", title, detail: time ? `Now at ${clock(time)}` : "Turned off" };
    }
    case "completed":
      return { mark: "done", title, detail: set.scheduled_for ? `Done, back on ${low(dayName(set.scheduled_for, today))}` : "Done" };
    case "dropped":
      return { mark: "remove", title, detail: "Dropped" };
    case "deleted":
      return { mark: "remove", title, detail: "Deleted" };
    case "reminder_set":
      return { mark: "remind", title, detail: set.remind_at ? `Reminder ${low(whenLabel(set.remind_at, today, zone))}` : "Reminder removed" };
    case "rescheduled": {
      if (set.scheduled_for) return { mark: "move", title, detail: `Moved to ${low(dayName(set.scheduled_for, today))}` };
      if (set.due_at) return { mark: "move", title, detail: `${c.kind === "event" ? "Moved to" : "Now due"} ${low(whenLabel(set.due_at, today, zone))}` };
      return { mark: "move", title, detail: "Date removed" };
    }
    default: {
      const parts: string[] = [];
      const own = Object.entries(set.attrs ?? {}).filter(([k]) => k.startsWith("f_"));
      if (own.length) parts.push(own.map(([k, v]) => (v === null ? `${fieldLabel(k)} removed` : `${fieldLabel(k)}: ${String(v)}`)).join(", "));
      if (set.attrs?.asked) parts.push("changed");
      if (set.attrs?.roles) parts.push("role added");
      if (set.attrs?.me) parts.push("that's you");
      if (set.attrs?.deadline !== undefined) parts.push(set.attrs.deadline ? `${String(set.attrs.deadline)} deadline` : "deadline as it was");
      if (set.attrs?.ongoing !== undefined) parts.push(set.attrs.ongoing ? "ongoing" : "no longer ongoing");
      const state = entry && TRACKERS.some((t) => set.attrs?.[t] !== undefined) ? trackState(entry, now, zone) : undefined;
      if (state) parts.push(state);
      if (set.title) parts.push("renamed");
      if (set.priority !== undefined) parts.push(set.priority ? `priority ${set.priority}` : "normal priority");
      if (set.status) parts.push(set.status === "waiting" ? "waiting" : "open again");
      if (set.body !== undefined) parts.push("note added");
      if (set.attrs?.repeat !== undefined) parts.push(repeatLabel(set.attrs.repeat)?.toLowerCase() ?? "no longer repeats");
      if (set.attrs?.brief !== undefined) parts.push(set.attrs.brief ? "in every morning brief" : "no longer in the brief");
      if (set.attrs?.people !== undefined) parts.push("people added");
      if (c.links?.some((l) => l.was === "added")) parts.push(`now in ${c.project ?? "a project"}`);
      const detail = parts.join(", ") || (c.unread ? "" : "updated");
      return { mark: "edit", title, detail: detail && detail[0].toUpperCase() + detail.slice(1) };
    }
  }
}

export const nextDays = (today: string, n: number): string[] => Array.from({ length: n }, (_, i) => addDays(today, i));
