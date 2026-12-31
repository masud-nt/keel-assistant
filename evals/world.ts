import { applySet, bucketise, buildContext, resolveActions, zoneFor, type Action, type Block, type Change, type ChatRequest, type Entry, type EntrySet, type Link, type Mode, type StreamEvent, type Turn } from "@pa/shared";

/** A busy, fictional week. Every case starts from it, so prompts are as long and as messy as real ones. */
export const TZ = "Asia/Dhaka";
export const zone = zoneFor(TZ);
export const NOW = "2026-12-30T11:00:00+06:00"; // a Wednesday

/** When Keel comes by itself in this world. */
export const SETTINGS = { tz: TZ, brief_time: "08:00", review_time: "21:00" };

type Row = [project: string | null, kind: string, title: string, set?: EntrySet];
const PROJECTS = ["Northwind", "Lumen", "Shop C", "Shop D", "Greenleaf", "Consulting"];
const ROWS: Row[] = [
  ["Northwind", "task", "Fix checkout bug", { due_at: "2026-12-30T17:00:00+06:00", priority: "high" }],
  ["Consulting", "task", "Reply to Karim about the contract", { scheduled_for: "2026-12-30" }],
  ["Lumen", "event", "Call with Nadia", { due_at: "2026-12-30T15:00:00+06:00" }],
  ["Northwind", "task", "Check server costs", { scheduled_for: "2026-12-30" }],
  ["Shop D", "task", "Send invoice to Shop D", { scheduled_for: "2026-12-27" }],
  ["Lumen", "task", "Update landing page copy", { scheduled_for: "2026-12-23" }],
  ["Northwind", "task", "Prepare investor deck", { scheduled_for: "2027-01-02", due_at: "2027-01-05T18:00:00+06:00", priority: "high", body: "Rafi wants 10 slides: problem, traction, ask. Numbers from the Q4 sheet." }],
  ["Shop C", "event", "Partner meeting with Shop C", { due_at: "2026-12-31T11:00:00+06:00" }],
  ["Greenleaf", "task", "Order packaging samples", { scheduled_for: "2027-01-01" }],
  [null, "task", "Pay office rent", { scheduled_for: "2027-01-01", attrs: { repeat: "monthly:1" } }],
  ["Greenleaf", "task", "Logo files from Tania", { status: "waiting", due_at: "2026-12-31T23:59:00+06:00", attrs: { people: ["Tania"] } }],
  ["Shop C", "idea", "Loyalty points for repeat buyers"],
  [null, "task", "Learn Figma auto layout"],
  ["Greenleaf", "note", "Greenleaf supplier prices", { body: "Jute bag 45, box 22, minimum order 500 pieces" }],
  ["Lumen", "decision", "Use Stripe for Lumen payments", { body: "Chosen over Paddle because payouts are faster" }],
  ["Shop D", "decision", "Keep Shop D price at 990"],
  ["Consulting", "person", "Karim", { body: "Consulting client, runs Delta Textiles. Prefers WhatsApp." }],
  ["Northwind", "person", "Rafi", { body: "Co-founder of Northwind, handles product." }],
  ["Lumen", "person", "Nadia", { body: "Designer at Lumen" }],
  [null, "preference", "No meetings before 11"],
  ["Northwind", "task", "Set up analytics", { status: "done", attrs: { done_at: "2026-12-28T10:00:00.000Z" } }],
  ["Lumen", "task", "Renew domain", { status: "done", attrs: { done_at: "2026-12-29T10:00:00.000Z" } }],
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20);
export const idOf = (title: string) => slug(title);

export function baseWorld(extra: Row[] = []): { entries: Entry[]; links: Link[] } {
  const at = "2026-12-20T05:00:00.000Z";
  const entries = PROJECTS.map((title) => applySet(undefined, slug(title), { kind: "project", title }, at));
  const links: Link[] = [];
  for (const [project, kind, title, set] of [...ROWS, ...extra]) {
    const id = slug(title);
    entries.push(applySet(undefined, id, { kind, title, status: kind === "task" ? "open" : undefined, ...set }, at));
    if (project) links.push({ id: `l${id}`, from: id, to: slug(project), relation: "part_of" });
  }
  return { entries, links };
}

export type Case = {
  name: string;
  /** What they say. */
  text: string;
  mode?: Mode;
  now?: string;
  extra?: Row[];
  turns?: Turn[];
  /** Titles of items the last messages touched. */
  recent?: string[];
  /** Title of the item or project on screen. */
  focus?: string;
  /** What a perfect assistant would write. {{Title}} stands for that item's number. Proves the checks are fair. */
  golden: string;
  check(o: Outcome): Record<string, boolean>;
};

export type Outcome = {
  /** Items that are new, projects aside. */
  added: Entry[];
  /** Items that existed and now look different, by title. */
  changed: Entry[];
  changes: Change[];
  actions: Action[];
  blocks: Block[];
  reply: string;
  get(title: string): Entry | undefined;
  projectOf(e: Entry | undefined): string | undefined;
  /** Finds a new item by words in its title or note. */
  find(words: RegExp, kind?: string): Entry | undefined;
  day(e: Entry | undefined): string | undefined;
  /** Local "2026-12-31T17:00", or just the day when no time was given. */
  due(e: Entry | undefined): string | undefined;
  remind(e: Entry | undefined): string | undefined;
  entries: Entry[];
  /** What they changed about Keel itself. */
  settings: Partial<typeof SETTINGS>;
};

export function requestFor(c: Case): { request: ChatRequest; world: ReturnType<typeof baseWorld> } {
  const world = baseWorld(c.extra);
  const context = buildContext({
    mode: c.mode ?? "chat",
    text: c.text,
    ...world,
    turns: c.turns ?? [],
    zone,
    now: new Date(c.now ?? NOW),
    focusId: c.focus && slug(c.focus),
    recentIds: (c.recent ?? []).map(slug),
    settings: SETTINGS,
  });
  return { request: { mode: c.mode ?? "chat", text: c.text, context }, world };
}

/** Works out what the user's memory looks like after the assistant's answer. */
export function outcome(c: Case, events: StreamEvent[]): Outcome {
  const { entries: before, links: linksBefore } = baseWorld(c.extra);
  const actions = events.flatMap((e) => (e.e === "action" ? [e.action] : []));
  let n = 0;
  const { ops, changes } = resolveActions(actions, { entries: before, links: linksBefore, zone, now: new Date(c.now ?? NOW), newId: () => `new${n++}`, cause: "m", focusId: c.focus && slug(c.focus), settings: SETTINGS, me: "Maya Rahman" });
  const entries = new Map(before.map((e) => [e.id, e]));
  const links = new Map(linksBefore.map((l) => [l.id, l]));
  for (const op of ops) {
    if (op.t === "entry") entries.set(op.id, applySet(entries.get(op.id), op.id, op.set, op.at));
    if (op.t === "link") links.set(op.id, { id: op.id, from: op.from, to: op.to, relation: op.relation, ...(op.deleted ? { deleted_at: op.at } : {}) });
  }
  const known = new Map(before.map((e) => [e.id, e]));
  const live = [...entries.values()].filter((e) => !e.deleted_at);
  const added = live.filter((e) => !known.has(e.id) && e.kind !== "project" && e.kind !== "type");
  const local = (iso: string | undefined) => {
    if (!iso) return undefined;
    const t = zone.toLocal(iso);
    return t.time === "23:59" ? t.date : `${t.date}T${t.time}`;
  };
  return {
    added,
    changed: [...entries.values()].filter((e) => known.has(e.id) && known.get(e.id) !== e),
    changes,
    actions,
    blocks: actions.flatMap((a) => (a.do === "show" ? [a.block] : [])),
    reply: events.map((e) => (e.e === "text" ? e.d : "")).join("").trim(),
    entries: live,
    settings: Object.assign({}, ...ops.flatMap((op) => (op.t === "settings" ? [op.set] : []))),
    get: (title) => entries.get(slug(title)),
    projectOf: (e) => {
      const l = e && [...links.values()].find((x) => x.from === e.id && x.relation === "part_of" && !x.deleted_at);
      return l && entries.get(l.to)?.title;
    },
    find: (words, kind) => added.find((e) => words.test(`${e.title} ${e.body ?? ""}`) && (!kind || kind.split("|").includes(e.kind))),
    day: (e) => e?.scheduled_for ?? local(e?.due_at)?.slice(0, 10) ?? local(e?.remind_at)?.slice(0, 10),
    due: (e) => local(e?.due_at),
    remind: (e) => local(e?.remind_at),
  };
}

/** Items that are open today or late, for the evening review. */
export function openNow(c: Case): Entry[] {
  const b = bucketise(baseWorld(c.extra).entries, zone.toLocal(new Date(c.now ?? NOW)).date, zone);
  return [...b.overdue, ...b.today];
}
