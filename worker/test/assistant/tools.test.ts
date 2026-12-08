import { describe, it, expect, beforeEach } from "vitest";
import type { Change } from "@pa/shared";
import { freshDb } from "../helpers/surreal";
import { SurrealRepository } from "../../src/repo/surreal-repository";
import { buildTools } from "../../src/assistant/tools";

const DIM = 768;
// Deterministic fake embedding: texts mentioning "supplier" share one vector; others hash to a spread-out unit vector.
async function fakeEmbed(text: string): Promise<number[]> {
  const v = new Array(DIM).fill(0);
  if (/supplier/i.test(text)) {
    v[3] = 1;
    return v;
  }
  let h = 7;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  v[10 + (h % (DIM - 10))] = 1;
  return v;
}

let repo: SurrealRepository;
let changes: Change[];
let tools: ReturnType<typeof buildTools>;
const opts = { toolCallId: "t1", messages: [] } as never;
const run = (name: string, input: unknown) => (tools as any)[name].execute(input, opts);

beforeEach(async () => {
  repo = new SurrealRepository(await freshDb());
  changes = [];
  tools = buildTools({ repo, embed: fakeEmbed, owner: "a", messageId: "m1", tz: "Asia/Dhaka", changes });
});

describe("remember", () => {
  it("task with project_id creates entry + part_of link and records created+linked", async () => {
    const p = await repo.createEntry("a", { kind: "project", title: "B" });
    const r = await run("remember", { kind: "task", title: "Ship beta backend", project_id: p.id, due_at: "2026-12-20T18:00:00+06:00" });
    expect(r.status).toBe("created");
    const linked = await repo.listEntries("a", { linkedTo: p.id });
    expect(linked.map((e) => e.title)).toEqual(["Ship beta backend"]);
    expect(changes.map((c) => c.op)).toEqual(["created", "linked"]);
    expect(changes[0]).toMatchObject({ kind: "task", title: "Ship beta backend", project: "B", entry_id: r.id });
  });

  it('project "Company B" when project "B" exists → status exists, nothing created', async () => {
    const p = await repo.createEntry("a", { kind: "project", title: "B" });
    const r = await run("remember", { kind: "project", title: "Company B" });
    expect(r).toEqual({ status: "exists", id: p.id, title: "B" });
    expect(await repo.listEntries("a", { kind: "project" })).toHaveLength(1);
    expect(changes).toEqual([]);
  });

  it("person similar by embedding (score ≥ 0.86) → exists", async () => {
    const existing = await run("remember", { kind: "person", title: "Karim (E's supplier)" });
    const r = await run("remember", { kind: "person", title: "Mr. Karim, supplier for E" });
    expect(r).toMatchObject({ status: "exists", id: existing.id });
  });

  it("idea never resolves (kinds other than project/person always create)", async () => {
    await run("remember", { kind: "idea", title: "Loyalty program" });
    const r = await run("remember", { kind: "idea", title: "Loyalty program" });
    expect(r.status).toBe("created");
    expect(await repo.listEntries("a", { kind: "idea" })).toHaveLength(2);
  });

  it('due_at "next friday" → {error} and no entry created', async () => {
    const r = await run("remember", { kind: "task", title: "x", due_at: "next friday" });
    expect(r.error).toMatch(/due_at/);
    expect(await repo.listEntries("a", {})).toHaveLength(0);
    expect(changes).toEqual([]);
  });

  it("remind_at records reminder_set with the time", async () => {
    const r = await run("remember", { kind: "task", title: "Call CEO", remind_at: "2026-12-10T10:00:00+06:00" });
    expect(changes.map((c) => c.op)).toEqual(["created", "reminder_set"]);
    expect(changes[1]).toMatchObject({ entry_id: r.id, details: { remind_at: "2026-12-10T10:00:00+06:00" } });
  });
});

describe("other tools", () => {
  it("complete_item records completed and sets status done", async () => {
    const e = await repo.createEntry("a", { kind: "task", title: "t", status: "open" });
    expect(await run("complete_item", { id: e.id })).toMatchObject({ ok: true });
    expect((await repo.getEntry("a", e.id))!.status).toBe("done");
    expect(changes).toMatchObject([{ op: "completed", entry_id: e.id, title: "t" }]);
  });

  it('update_item on unknown id → {error:"not_found"}', async () => {
    expect(await run("update_item", { id: "nope", changes: { title: "x" } })).toEqual({ error: "not_found" });
  });

  it("reschedule_item validates scheduled_for", async () => {
    const e = await repo.createEntry("a", { kind: "task", title: "t" });
    expect((await run("reschedule_item", { id: e.id, scheduled_for: "tomorrow" })).error).toMatch(/scheduled_for/);
    expect(await run("reschedule_item", { id: e.id, scheduled_for: "2026-12-09" })).toMatchObject({ ok: true });
    expect((await repo.getEntry("a", e.id))!.scheduled_for).toBe("2026-12-09");
  });

  it("recall rows are compact: body ≤ 200 chars, includes project title when linked", async () => {
    const p = await repo.createEntry("a", { kind: "project", title: "C" });
    const r1 = await run("remember", { kind: "task", title: "Checkout page", body: "z".repeat(500), project_id: p.id });
    const rows = await run("recall", { query: "Checkout page" });
    const row = rows.find((x: { id: string }) => x.id === r1.id);
    expect(row.body.length).toBeLessThanOrEqual(200);
    expect(row.project).toBe("C");
    expect(row).not.toHaveProperty("attrs");
  });

  it("register_kind records only when new", async () => {
    await run("register_kind", { name: "supplier", description: "A vendor" });
    await run("register_kind", { name: "supplier", description: "A vendor" });
    expect(changes.filter((c) => c.op === "kind_registered")).toHaveLength(1);
  });

  it("every write carries cause_message = ctx.messageId", async () => {
    const p = await repo.createEntry("a", { kind: "project", title: "D" });
    const r = await run("remember", { kind: "task", title: "Landing page", project_id: p.id });
    await run("complete_item", { id: r.id });
    const ch = await repo.changesByMessage("a", "m1");
    expect(ch.revisions.map((x) => x.entry_id)).toEqual([r.id, r.id]);
    expect(ch.links).toHaveLength(1);
  });
});

describe("review fixes: project matching by words", () => {
  it('"AI" does not match existing "Email campaign"', async () => {
    await repo.createEntry("a", { kind: "project", title: "Email campaign" });
    expect((await run("remember", { kind: "project", title: "AI" })).status).toBe("created");
  });
  it('"B" does not match "Job board"', async () => {
    await repo.createEntry("a", { kind: "project", title: "Job board" });
    expect((await run("remember", { kind: "project", title: "B" })).status).toBe("created");
  });
  it('"B startup" and "Startup B" match existing "B"', async () => {
    const p = await repo.createEntry("a", { kind: "project", title: "B" });
    expect(await run("remember", { kind: "project", title: "B startup" })).toMatchObject({ status: "exists", id: p.id });
    expect(await run("remember", { kind: "project", title: "Startup B" })).toMatchObject({ status: "exists", id: p.id });
  });
});
