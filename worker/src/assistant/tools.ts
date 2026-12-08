import { tool } from "ai";
import { z } from "zod";
import { EntryPatch, EntryStatus, Priority, type Change, type Entry, type EntryInput } from "@pa/shared";
import { NotFoundError, type MemoryRepository } from "../repo/memory-repository";
import { entryEmbeddingText } from "../ai/embed";

export type ToolCtx = {
  repo: MemoryRepository;
  embed: (text: string) => Promise<number[]>;
  owner: string;
  messageId: string;
  tz: string;
  /** Every write appends here; the receipt is built from this, never from model text. */
  changes: Change[];
};

const RESOLVE_KINDS = new Set(["project", "person"]);
const RESOLVE_SCORE = 0.86;
const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

type Err = { error: string };

function checkDates(x: { due_at?: string | null; remind_at?: string | null; scheduled_for?: string | null }): Err | null {
  for (const k of ["due_at", "remind_at"] as const) {
    const v = x[k];
    if (v != null && (!ISO_WITH_OFFSET.test(v) || Number.isNaN(Date.parse(v)))) {
      return { error: `${k} must be an absolute ISO-8601 datetime with offset, e.g. 2026-12-20T18:00:00+06:00` };
    }
  }
  if (x.scheduled_for != null && !DAY.test(x.scheduled_for)) {
    return { error: "scheduled_for must be a local day YYYY-MM-DD" };
  }
  return null;
}

const FILLER = new Set(["company", "startup", "project", "the", "inc", "ltd", "llc", "co", "store", "shop", "mr", "mrs", "ms"]);

/** Significant lowercase words of a title (filler words like "company"/"startup" removed). */
function words(s: string): Set<string> {
  const all = s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const sig = all.filter((w) => !FILLER.has(w));
  return new Set(sig.length ? sig : all);
}

/** Same entity if one title's significant words are a subset of the other's ("B" ~ "Company B" ~ "B startup"). */
function sameName(a: string, b: string): boolean {
  const wa = words(a);
  const wb = words(b);
  if (!wa.size || !wb.size) return false;
  const [small, big] = wa.size <= wb.size ? [wa, wb] : [wb, wa];
  return [...small].every((w) => big.has(w));
}

async function projectTitleOf(ctx: ToolCtx, entryId: string): Promise<string | undefined> {
  const links = await ctx.repo.linksOf(ctx.owner, entryId);
  const pl = links.find((l) => l.from === entryId && l.relation === "part_of");
  if (!pl) return undefined;
  return (await ctx.repo.getEntry(ctx.owner, pl.to))?.title;
}

async function compact(ctx: ToolCtx, e: Entry) {
  return {
    id: e.id,
    kind: e.kind,
    title: e.title,
    body: (e.body ?? "").slice(0, 200),
    status: e.status,
    due_at: e.due_at,
    scheduled_for: e.scheduled_for,
    project: await projectTitleOf(ctx, e.id),
  };
}

async function safe<T>(fn: () => Promise<T>): Promise<T | Err> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof NotFoundError) return { error: "not_found" };
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export function buildTools(ctx: ToolCtx) {
  const { repo, owner, messageId } = ctx;
  const cause = { causeMessage: messageId };

  return {
    recall: tool({
      description: "Search memory by meaning. Use before creating anything that might already exist, and to answer questions.",
      inputSchema: z.object({ query: z.string().min(1), kind: z.string().optional(), k: z.number().int().min(1).max(8).optional() }),
      execute: async ({ query, kind, k }) =>
        safe(async () => {
          const hits = await repo.searchSimilar(owner, await ctx.embed(query), k ?? 6, { kind });
          return Promise.all(hits.map((h) => compact(ctx, h.entry)));
        }),
    }),

    list_items: tool({
      description: "List items by filters (kind, status, day, due before, project).",
      inputSchema: z.object({
        kind: z.string().optional(),
        status: EntryStatus.optional(),
        scheduled_for: z.string().optional(),
        due_before: z.string().optional(),
        project_id: z.string().optional(),
      }),
      execute: async (f) =>
        safe(async () => {
          const bad = checkDates({ scheduled_for: f.scheduled_for, due_at: f.due_before });
          if (bad) return bad;
          const rows = await repo.listEntries(owner, {
            kind: f.kind,
            status: f.status,
            scheduledFor: f.scheduled_for,
            dueBefore: f.due_before,
            linkedTo: f.project_id,
            limit: 20,
          });
          return Promise.all(rows.map((e) => compact(ctx, e)));
        }),
    }),

    remember: tool({
      description:
        "Save a new memory (task, idea, decision, event, note, person, project, or any kind). Projects and people are de-duplicated automatically: if one already exists you get {status:'exists', id} — reuse that id.",
      inputSchema: z.object({
        kind: z.string().min(1),
        title: z.string().min(1),
        body: z.string().optional(),
        attrs: z.record(z.string(), z.unknown()).optional(),
        status: EntryStatus.optional(),
        priority: Priority.optional(),
        due_at: z.string().optional(),
        remind_at: z.string().optional(),
        scheduled_for: z.string().optional(),
        project_id: z.string().optional(),
        relation_to_project: z.string().optional(),
      }),
      execute: async (a) =>
        safe(async () => {
          const bad = checkDates(a);
          if (bad) return bad;
          const input: EntryInput = {
            kind: a.kind,
            title: a.title,
            body: a.body,
            attrs: a.attrs,
            status: a.status,
            priority: a.priority,
            due_at: a.due_at,
            remind_at: a.remind_at,
            scheduled_for: a.scheduled_for,
            source_message: messageId,
          };
          const vec = await ctx.embed(entryEmbeddingText(input));

          if (RESOLVE_KINDS.has(a.kind)) {
            const sameKind = await repo.listEntries(owner, { kind: a.kind, limit: 200 });
            const byTitle = sameKind.find((e) => sameName(e.title, a.title));
            if (byTitle) return { status: "exists" as const, id: byTitle.id, title: byTitle.title };
            const [top] = await repo.searchSimilar(owner, vec, 1, { kind: a.kind });
            if (top && top.score >= RESOLVE_SCORE) return { status: "exists" as const, id: top.entry.id, title: top.entry.title };
          }

          let project: string | undefined;
          if (a.project_id) {
            const p = await repo.getEntry(owner, a.project_id);
            if (!p || p.deleted_at) return { error: "project_id not_found" };
            project = p.title;
          }
          const e = await repo.createEntry(owner, input, vec, cause);
          ctx.changes.push({ op: "created", entry_id: e.id, kind: e.kind, title: e.title, project });
          if (a.project_id) {
            const l = await repo.link(owner, { from: e.id, to: a.project_id, relation: a.relation_to_project ?? "part_of" }, cause);
            ctx.changes.push({ op: "linked", link_id: l.id, entry_id: e.id });
          }
          if (a.remind_at) ctx.changes.push({ op: "reminder_set", entry_id: e.id, title: e.title, details: { remind_at: a.remind_at } });
          return { status: "created" as const, id: e.id };
        }),
    }),

    update_item: tool({
      description: "Change fields of an existing item. Use null to clear status/priority/due_at/remind_at/scheduled_for. attrs replaces the whole attrs object.",
      inputSchema: z.object({ id: z.string().min(1), changes: EntryPatch }),
      execute: async ({ id, changes }) =>
        safe(async () => {
          const bad = checkDates(changes);
          if (bad) return bad;
          const cur = await repo.getEntry(owner, id);
          if (!cur || cur.deleted_at) return { error: "not_found" };
          const textChanged = ["title", "body", "attrs", "kind"].some((k) => (changes as Record<string, unknown>)[k] !== undefined);
          const embedding = textChanged ? await ctx.embed(entryEmbeddingText({ ...cur, ...changes, attrs: changes.attrs ?? cur.attrs })) : undefined;
          const e = await repo.updateEntry(owner, id, changes, { ...cause, embedding });
          ctx.changes.push({ op: "updated", entry_id: e.id, kind: e.kind, title: e.title });
          if (changes.remind_at) ctx.changes.push({ op: "reminder_set", entry_id: e.id, title: e.title, details: { remind_at: changes.remind_at } });
          return { ok: true, id: e.id };
        }),
    }),

    complete_item: tool({
      description: "Mark an item as done.",
      inputSchema: z.object({ id: z.string().min(1) }),
      execute: async ({ id }) =>
        safe(async () => {
          const e = await repo.updateEntry(owner, id, { status: "done" }, cause);
          ctx.changes.push({ op: "completed", entry_id: e.id, kind: e.kind, title: e.title });
          return { ok: true, id: e.id };
        }),
    }),

    reschedule_item: tool({
      description: "Move an item to another day (scheduled_for YYYY-MM-DD) and/or change its deadline (due_at with offset).",
      inputSchema: z.object({ id: z.string().min(1), scheduled_for: z.string().optional(), due_at: z.string().optional() }),
      execute: async ({ id, scheduled_for, due_at }) =>
        safe(async () => {
          const bad = checkDates({ scheduled_for, due_at });
          if (bad) return bad;
          const e = await repo.updateEntry(owner, id, { scheduled_for, due_at }, cause);
          ctx.changes.push({ op: "rescheduled", entry_id: e.id, kind: e.kind, title: e.title, details: { scheduled_for, due_at } });
          return { ok: true, id: e.id };
        }),
    }),

    set_reminder: tool({
      description: "Set a reminder time on an item (remind_at with offset).",
      inputSchema: z.object({ id: z.string().min(1), remind_at: z.string() }),
      execute: async ({ id, remind_at }) =>
        safe(async () => {
          const bad = checkDates({ remind_at });
          if (bad) return bad;
          const e = await repo.updateEntry(owner, id, { remind_at }, cause);
          ctx.changes.push({ op: "reminder_set", entry_id: e.id, title: e.title, details: { remind_at } });
          return { ok: true, id: e.id };
        }),
    }),

    link_items: tool({
      description: "Relate two items, e.g. relation part_of, related_to, blocks, about_person, attached_to.",
      inputSchema: z.object({ from_id: z.string().min(1), to_id: z.string().min(1), relation: z.string().min(1) }),
      execute: async ({ from_id, to_id, relation }) =>
        safe(async () => {
          const l = await repo.link(owner, { from: from_id, to: to_id, relation }, cause);
          ctx.changes.push({ op: "linked", link_id: l.id, entry_id: from_id, details: { to: to_id, relation } });
          return { ok: true, id: l.id };
        }),
    }),

    register_kind: tool({
      description: "Register a new kind of memory the first time you meet it (e.g. 'supplier', 'meeting').",
      inputSchema: z.object({ name: z.string().min(1), description: z.string().min(1), suggested_attrs: z.array(z.string()).optional() }),
      execute: async ({ name, description, suggested_attrs }) =>
        safe(async () => {
          const r = await repo.registerKind(owner, { name, description, suggested_attrs: suggested_attrs ?? [] }, cause);
          if (r.created) ctx.changes.push({ op: "kind_registered", kind: name });
          return { ok: true, created: r.created };
        }),
    }),
  };
}
