import { addDays, bucketise, byDayOrder, dayDiff, dayOf, doneAt, isActionable, isClosed, nextTurns, priorityRank, timeOf, trackerOf, type Buckets, type Check, type Entry, type Link, type Zone } from "@pa/shared";

type Entries = ReadonlyMap<string, Entry>;
type Links = ReadonlyMap<string, Link>;

/** Remembers the last answer. The maps are replaced on every change, so comparing references is enough. */
function lastCall<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  let args: A | undefined;
  let result: R;
  return (...next) => {
    if (!args || next.some((x, i) => x !== args![i])) {
      result = fn(...next);
      args = next;
    }
    return result;
  };
}

export const HUES = 8;

export type Index = {
  /** Live projects, oldest first. */
  projects: Entry[];
  projectOf(id: string): Entry | undefined;
  /** People can be in several. */
  projectsOf(id: string): Entry[];
  membersOf(projectId: string): Entry[];
  photosOf(id: string): Entry[];
  /** Which venture colour a project wears. */
  hueOf(projectId: string): number;
  /** Everything else an item is tied to. */
  relatedTo(id: string): Array<{ link: Link; entry: Entry }>;
};

export const indexOf = lastCall((entries: Entries, links: Links): Index => {
  const live = (id: string) => {
    const e = entries.get(id);
    return e && !e.deleted_at ? e : undefined;
  };
  const project = new Map<string, Entry>();
  const homes = new Map<string, Entry[]>();
  const members = new Map<string, Entry[]>();
  const photos = new Map<string, Entry[]>();
  const related = new Map<string, Array<{ link: Link; entry: Entry }>>();
  const push = <T,>(m: Map<string, T[]>, k: string, v: T) => void (m.get(k)?.push(v) ?? m.set(k, [v]));
  for (const l of links.values()) {
    if (l.deleted_at) continue;
    const [from, to] = [live(l.from), live(l.to)];
    if (!from || !to) continue;
    if (l.relation === "part_of" && to.kind === "project") {
      project.set(from.id, to);
      push(homes, from.id, to);
      push(members, to.id, from);
    } else if (l.relation === "attached_to" && from.kind === "image") push(photos, to.id, from);
    else {
      push(related, from.id, { link: l, entry: to });
      push(related, to.id, { link: l, entry: from });
    }
  }
  // Colours follow the order projects were made in. Deleted ones keep their turn, so the others never change colour.
  const all = [...entries.values()].filter((e) => e.kind === "project").sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1));
  const hue = new Map(all.map((p, i) => [p.id, typeof p.attrs?.hue === "number" ? p.attrs.hue % HUES : i % HUES]));
  const none: never[] = [];
  return {
    projects: all.filter((p) => !p.deleted_at),
    projectOf: (id) => project.get(id),
    projectsOf: (id) => homes.get(id) ?? none,
    membersOf: (id) => members.get(id) ?? none,
    photosOf: (id) => photos.get(id) ?? none,
    hueOf: (id) => hue.get(id) ?? 0,
    relatedTo: (id) => related.get(id) ?? none,
  };
});

// ---- Today ----------------------------------------------------------------------------------------------------

export type Today = Buckets & { day: string };

const bucketsOn = lastCall((entries: Entries, day: string, zone: Zone): Today => ({ ...bucketise(entries.values(), day, zone), day }));
/** The lists for the current day. Only worked out again when something changed or the day did. */
export const todayOf = (entries: Entries, now: Date | string, zone: Zone): Today => bucketsOn(entries, typeof now === "string" ? now : zone.toLocal(now).date, zone);

/** When the evening starts for someone who has turned the review off, in minutes. */
const EVENING = 18 * 60;
/** Until then it is still last night. */
export const NIGHT_ENDS = 4 * 60;
export const minuteOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Which day an evening review is about, and whether it is time for one. Past midnight that is still the day that has just ended. */
export function reviewOf(now: Date, zone: Zone, reviewTime: string | undefined): { day: string; evening: boolean } {
  const { date, time } = zone.toLocal(now);
  const minute = minuteOf(time);
  if (minute < NIGHT_ENDS) return { day: addDays(date, -1), evening: true };
  const chosen = reviewTime ? minuteOf(reviewTime) : undefined;
  const from = chosen === undefined ? EVENING : (chosen < NIGHT_ENDS ? chosen + 24 * 60 : chosen) - 60;
  return { day: date, evening: minute >= from };
}

/** The first of these times that is still to come, today or tomorrow. */
export function nextSlot(times: string[], now: Date, zone: Zone): { day: string; time: string } {
  const { date, time } = zone.toLocal(now);
  const today = times.find((t) => t > time);
  return today ? { day: date, time: today } : { day: addDays(date, 1), time: times[0] };
}

const STARTED_AGO = 15;
const SOON = 90;

/** What to do now: whatever is about to start, else the most important thing, else the next deadline. */
export function nextUp(today: Entry[], now: Date, zone: Zone): Entry | undefined {
  const minute = minuteOf(zone.toLocal(now).time);
  const timed = today.flatMap((e) => {
    const t = timeOf(e, zone);
    return t ? [{ e, at: minuteOf(t) }] : [];
  });
  const soon = timed.filter((x) => x.at >= minute - STARTED_AGO && x.at <= minute + SOON).sort((a, b) => a.at - b.at)[0];
  if (soon) return soon.e;
  const doable = today.filter((e) => e.kind !== "event");
  const top = [...doable].sort((a, b) => priorityRank(a) - priorityRank(b))[0];
  if (top && priorityRank(top) < 2) return top;
  return timed.filter((x) => x.at >= minute).sort((a, b) => a.at - b.at)[0]?.e ?? doable[0];
}

const EVENT_LASTS = 60 * 60_000;
/** Events have no end, so an hour is taken as one. Tasks are never over by themselves. */
export const overAt = (e: Entry, zone: Zone): number | undefined => (e.kind === "event" && e.due_at && timeOf(e, zone) ? Date.parse(e.due_at) + EVENT_LASTS : undefined);
export const isOver = (e: Entry, now: Date, zone: Zone): boolean => (overAt(e, zone) ?? Infinity) <= now.getTime();

export function statusLine(t: Today, now: Date, zone: Zone): string {
  const late = t.overdue.length ? `, ${t.overdue.length} late` : "";
  const left = t.today.filter((e) => !isOver(e, now, zone)).length;
  if (left) return `${left} left today${late}${!late && t.done.length ? `, ${t.done.length} done` : ""}.`;
  if (late) return `Nothing planned today${late}.`;
  if (t.done.length) return `All done. ${t.done.length} finished today.`;
  return "Nothing planned today.";
}

export type Tick = { id: string; title: string; minute: number; done: boolean; event: boolean };

export function dayTicks(t: Pick<Today, "today" | "done">, zone: Zone): Tick[] {
  return [...t.today, ...t.done]
    .flatMap((e) => {
      const time = timeOf(e, zone);
      return time ? [{ id: e.id, title: e.title, minute: minuteOf(time), done: isClosed(e), event: e.kind === "event" }] : [];
    })
    .sort((a, b) => a.minute - b.minute);
}

// ---- Plan -----------------------------------------------------------------------------------------------------

export type DayLoad = { day: string; items: Entry[] };

/** Open items for each of `n` days. Late items count towards the first day: they are waiting there. */
export function weekLoad(entries: Entries, from: string, n: number, zone: Zone): DayLoad[] {
  const days = Array.from({ length: n }, (_, i): DayLoad => ({ day: addDays(from, i), items: [] }));
  for (const e of entries.values()) {
    if (!isActionable(e) || isClosed(e)) continue;
    const day = dayOf(e, zone);
    if (!day || (day < from && e.kind === "event")) continue;
    days[Math.max(0, dayDiff(from, day))]?.items.push(e);
  }
  return days;
}

const SPREAD_DAYS = 5;
/** More than this on one day is too much. The assistant is told the same. */
const FULL_DAY = 5;
/** A day for each open item, starting tomorrow: urgent ones first thing, late ones soon, the others wherever there is most room. */
export function spread(items: Entry[], entries: Entries, today: string, zone: Zone): Map<string, string> {
  const moving = new Set(items.map((e) => e.id));
  const from = addDays(today, 1);
  const load = weekLoad(new Map([...entries].filter(([id, e]) => !moving.has(id) && (dayOf(e, zone) ?? "") >= from)), from, SPREAD_DAYS, zone).map((d) => ({ day: d.day, n: d.items.length }));
  const deadline = (e: Entry) => (e.due_at ? zone.toLocal(e.due_at).date : "9999-12-31");
  const order = [...items].sort((a, b) => priorityRank(a) - priorityRank(b) || (deadline(a) < deadline(b) ? -1 : deadline(a) > deadline(b) ? 1 : 0));
  const plan = new Map<string, string>();
  for (const e of order) {
    const late = deadline(e) <= today;
    const open = load.filter((d, i) => i === 0 || (priorityRank(e) > 0 && (late || d.day <= deadline(e))));
    const emptiest = open.reduce((best, d) => (d.n < best.n ? d : best));
    const pick = (late && open.find((d) => d.n < FULL_DAY)) || emptiest;
    pick.n++;
    plan.set(e.id, pick.day);
  }
  return plan;
}

// ---- People ---------------------------------------------------------------------------------------------------

const isLetter = (ch: string | undefined) => !!ch && (ch.toLowerCase() !== ch.toUpperCase() || (ch >= "0" && ch <= "9"));
function names(text: string, name: string): boolean {
  const [t, n] = [text.toLowerCase(), name.toLowerCase()];
  for (let i = t.indexOf(n); i >= 0; i = t.indexOf(n, i + 1)) if (!isLetter(t[i - 1]) && !isLetter(t[i + n.length])) return true;
  return false;
}

/** Everything that names someone. */
export const mentionsOf = (entries: Entries, name: string): Entry[] =>
  [...entries.values()].filter((e) => !e.deleted_at && e.kind !== "person" && e.kind !== "project" && ((Array.isArray(e.attrs?.people) && e.attrs.people.some((p) => typeof p === "string" && names(p, name))) || names(`${e.title}\n${e.body ?? ""}`, name)));

// ---- Projects -------------------------------------------------------------------------------------------------

export type ProjectCard = { project: Entry; next?: Entry; open: number; late: number; quietDays: number; activity: number[] };

const ACTIVITY_DAYS = 14;

export const projectCards = lastCall((entries: Entries, index: Index, now: Date | string, zone: Zone): ProjectCard[] => {
  const today = typeof now === "string" ? now : zone.toLocal(now).date;
  const cards = index.projects.map((project): ProjectCard => {
    const members = index.membersOf(project.id);
    const b = bucketise(members, today, zone);
    const activity = Array<number>(ACTIVITY_DAYS).fill(0);
    let touched = zone.toLocal(project.created_at).date;
    for (const e of members) {
      const day = zone.toLocal(e.updated_at).date;
      if (day > touched) touched = day;
      for (const at of [e.created_at, ...finishes(e)]) {
        const ago = dayDiff(zone.toLocal(at).date, today);
        if (ago >= 0 && ago < ACTIVITY_DAYS) activity[ACTIVITY_DAYS - 1 - ago]++;
      }
    }
    return {
      project,
      next: b.overdue[0] ?? b.today[0] ?? b.upcoming[0] ?? b.someday[0] ?? b.waiting[0],
      open: b.overdue.length + b.today.length + b.upcoming.length + b.someday.length + b.waiting.length,
      late: b.overdue.length,
      quietDays: Math.max(0, dayDiff(touched, today)),
      activity,
    };
  });
  const need = (c: ProjectCard) => (c.late ? 0 : c.open && c.quietDays >= 7 ? 1 : c.open ? 2 : 3);
  return cards.sort((a, b) => need(a) - need(b) || b.late - a.late || b.open - a.open || (a.project.title < b.project.title ? -1 : 1));
});

/** Every time an item was finished. Repeating items are finished many times. */
export function finishes(e: Entry): string[] {
  const repeats = Array.isArray(e.attrs?.completions) ? (e.attrs.completions as unknown[]).filter((x): x is string => typeof x === "string") : [];
  return e.status === "done" ? [...repeats, doneAt(e)] : repeats;
}

// ---- Insights -------------------------------------------------------------------------------------------------

export type Insights = {
  /** The last four weeks, oldest first. */
  days: Array<{ day: string; count: number; parts: Array<{ projectId?: string; count: number }> }>;
  total: number;
  /** The four weeks before that. */
  before: number;
  shares: Array<{ project?: Entry; count: number }>;
  onTime: { hit: number; of: number };
};

const WINDOW = 28;

export const insightsOf = lastCall((entries: Entries, index: Index, now: Date | string, zone: Zone): Insights => {
  const today = typeof now === "string" ? now : zone.toLocal(now).date;
  const start = addDays(today, 1 - WINDOW);
  const perDay = new Map<string, Map<string, number>>();
  const perProject = new Map<string, number>();
  let [total, before, hit, of] = [0, 0, 0, 0];
  for (const e of entries.values()) {
    if (e.deleted_at) continue;
    const pid = index.projectOf(e.id)?.id ?? "";
    for (const at of finishes(e)) {
      const day = zone.toLocal(at).date;
      const ago = dayDiff(day, today);
      if (ago >= WINDOW && ago < WINDOW * 2) before++;
      if (ago < 0 || ago >= WINDOW) continue;
      total++;
      perProject.set(pid, (perProject.get(pid) ?? 0) + 1);
      const parts = perDay.get(day) ?? new Map<string, number>();
      perDay.set(day, parts.set(pid, (parts.get(pid) ?? 0) + 1));
    }
    if (e.status === "done" && e.due_at && dayDiff(zone.toLocal(doneAt(e)).date, today) < WINDOW) {
      of++;
      if (Date.parse(doneAt(e)) <= Date.parse(e.due_at)) hit++;
    }
  }
  return {
    days: Array.from({ length: WINDOW }, (_, i) => {
      const day = addDays(start, i);
      const parts = [...(perDay.get(day) ?? [])].map(([id, count]) => ({ ...(id ? { projectId: id } : {}), count })).sort((a, b) => ((a.projectId ?? "~") < (b.projectId ?? "~") ? -1 : 1));
      return { day, count: parts.reduce((n, p) => n + p.count, 0), parts };
    }),
    total,
    before,
    shares: [...perProject].map(([id, count]) => ({ ...(id ? { project: entries.get(id) } : {}), count })).sort((a, b) => b.count - a.count),
    onTime: { hit, of },
  };
});

// ---- Month ----------------------------------------------------------------------------------------------------

export type DaySort = "event" | "task" | "reminder" | "habit";
/** What a day's dot says about an item. A task that only has a reminder is one. */
export const sortOf = (e: Entry): DaySort => (trackerOf(e) ? "habit" : e.kind === "event" ? "event" : e.remind_at && !e.due_at && !e.scheduled_for ? "reminder" : "task");

/** Everything on each day of a month: what is planned, every turn of what repeats, what was finished, and the habits that were kept. */
export function monthOf(entries: Entries, month: string, today: string, zone: Zone): Map<string, Entry[]> {
  const out = new Map<string, Entry[]>();
  const put = (day: string | undefined, e: Entry) => {
    if (day?.startsWith(month) && !out.get(day)?.some((x) => x.id === e.id)) out.set(day, [...(out.get(day) ?? []), e]);
  };
  const last = `${month}-31`;
  const now = new Date(zone.toIso(today, "00:00"));
  for (const e of entries.values()) {
    if (e.deleted_at) continue;
    const check = e.attrs?.check as Check | undefined;
    if (trackerOf(e) === "check") for (const [day, marks] of Object.entries(check!.marks)) if (marks.includes(1)) put(day, e);
    if (!isActionable(e) || e.status === "dropped") continue;
    for (const at of finishes(e)) put(zone.toLocal(at).date, e);
    if (isClosed(e)) continue;
    put(dayOf(e, zone), e);
    if (e.attrs?.repeat && last >= today) for (const turn of nextTurns(e, zone, now, last, 0)) put(dayOf(turn, zone), e);
  }
  const order = byDayOrder(zone);
  for (const list of out.values()) list.sort(order);
  return out;
}
