import type { Entry } from "@pa/shared";
import type { MemoryRepository } from "../repo/memory-repository";
import { localNow } from "./prompt";

const HIDDEN_KINDS = new Set(["project", "image"]);
const isOpen = (e: Entry) => e.status !== "done" && e.status !== "dropped";

function byDueThenUpdated(a: Entry, b: Entry): number {
  const da = a.due_at ? Date.parse(a.due_at) : Infinity;
  const db = b.due_at ? Date.parse(b.due_at) : Infinity;
  if (da !== db) return da - db;
  return a.updated_at < b.updated_at ? -1 : a.updated_at > b.updated_at ? 1 : 0;
}

/** The user's day in `tz`: overdue open items, items due or scheduled today, and other urgent open items. */
export async function buildToday(
  repo: MemoryRepository,
  owner: string,
  tz: string,
  now: Date,
): Promise<{ date: string; overdue: Entry[]; today: Entry[]; urgent: Entry[] }> {
  const local = localNow(tz, now);
  const offset = local.iso.slice(-6);
  const start = Date.parse(`${local.date}T00:00:00${offset}`);
  const end = start + 24 * 60 * 60 * 1000;

  const all = (await repo.listEntries(owner, { limit: 1000 })).filter((e) => !HIDDEN_KINDS.has(e.kind) && isOpen(e));
  const today: Entry[] = [];
  const overdue: Entry[] = [];
  const urgent: Entry[] = [];
  for (const e of all) {
    const due = e.due_at ? Date.parse(e.due_at) : NaN;
    if (e.scheduled_for === local.date || (due >= start && due < end)) today.push(e);
    else if (due < start || (e.scheduled_for !== undefined && e.scheduled_for < local.date)) overdue.push(e);
    else if (e.priority === "urgent") urgent.push(e);
  }
  return { date: local.date, overdue: overdue.sort(byDueThenUpdated), today: today.sort(byDueThenUpdated), urgent: urgent.sort(byDueThenUpdated) };
}

export type EntryDetail = {
  entry: Entry;
  links: Array<{ id: string; relation: string; direction: "out" | "in"; other: { id: string; kind: string; title: string } }>;
  images: Array<{ id: string; title: string; file: unknown }>;
};

export async function buildEntryDetail(repo: MemoryRepository, owner: string, id: string): Promise<EntryDetail | null> {
  const entry = await repo.getEntry(owner, id);
  if (!entry || entry.deleted_at) return null;
  const links: EntryDetail["links"] = [];
  const images: EntryDetail["images"] = [];
  for (const l of await repo.linksOf(owner, id)) {
    const direction = l.from === id ? "out" : "in";
    const other = await repo.getEntry(owner, direction === "out" ? l.to : l.from);
    if (!other || other.deleted_at) continue;
    links.push({ id: l.id, relation: l.relation, direction, other: { id: other.id, kind: other.kind, title: other.title } });
    if (direction === "in" && l.relation === "attached_to" && other.kind === "image") {
      images.push({ id: other.id, title: other.title, file: (other.attrs as Record<string, unknown> | undefined)?.file });
    }
  }
  return { entry, links, images };
}
