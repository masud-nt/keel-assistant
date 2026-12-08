import { describe, it, expect, beforeEach } from "vitest";
import { freshDb } from "../helpers/surreal";
import { SurrealRepository } from "../../src/repo/surreal-repository";
import { buildToday, buildEntryDetail } from "../../src/assistant/today";

let repo: SurrealRepository;
beforeEach(async () => {
  repo = new SurrealRepository(await freshDb());
});
const NOW = new Date("2026-12-08T17:00:00Z"); // 23:00 in Asia/Dhaka
const TZ = "Asia/Dhaka";
const titles = (xs: Array<{ title: string }>) => xs.map((x) => x.title).sort();

describe("buildToday (Asia/Dhaka, 23:00 local)", () => {
  it("classifies by local day boundaries", async () => {
    await repo.createEntry("a", { kind: "task", title: "due 23:30 today", status: "open", due_at: "2026-12-08T23:30:00+06:00" });
    await repo.createEntry("a", { kind: "task", title: "due 00:10 tomorrow", status: "open", due_at: "2026-12-09T00:10:00+06:00" });
    await repo.createEntry("a", { kind: "task", title: "due yesterday", status: "open", due_at: "2026-12-07T12:00:00+06:00" });
    await repo.createEntry("a", { kind: "task", title: "done yesterday", status: "done", due_at: "2026-12-07T12:00:00+06:00" });
    await repo.createEntry("a", { kind: "task", title: "scheduled today", scheduled_for: "2026-12-08" });
    await repo.createEntry("a", { kind: "task", title: "urgent undated", status: "open", priority: "urgent" });
    await repo.createEntry("a", { kind: "project", title: "proj", scheduled_for: "2026-12-08" });
    await repo.createEntry("a", { kind: "image", title: "img", scheduled_for: "2026-12-08" });
    const t = await buildToday(repo, "a", TZ, NOW);
    expect(t.date).toBe("2026-12-08");
    expect(titles(t.today)).toEqual(["due 23:30 today", "scheduled today"]);
    expect(titles(t.overdue)).toEqual(["due yesterday"]);
    expect(titles(t.urgent)).toEqual(["urgent undated"]);
  });

  it("an urgent item that is due today appears only in today", async () => {
    await repo.createEntry("a", { kind: "task", title: "urgent today", priority: "urgent", scheduled_for: "2026-12-08" });
    const t = await buildToday(repo, "a", TZ, NOW);
    expect(titles(t.today)).toEqual(["urgent today"]);
    expect(t.urgent).toEqual([]);
  });
});

describe("buildEntryDetail", () => {
  it("returns links with other titles and attached images", async () => {
    const p = await repo.createEntry("a", { kind: "project", title: "C" });
    const t = await repo.createEntry("a", { kind: "task", title: "Checkout" });
    const img = await repo.createEntry("a", { kind: "image", title: "Sketch", attrs: { file: { key: "a/2026/12/x.jpg", thumb_key: "a/2026/12/x.jpg.thumb.jpg", mime: "image/jpeg" } } });
    await repo.link("a", { from: t.id, to: p.id, relation: "part_of" });
    await repo.link("a", { from: img.id, to: t.id, relation: "attached_to" });
    const d = await buildEntryDetail(repo, "a", t.id);
    expect(d!.entry.title).toBe("Checkout");
    expect(d!.links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ relation: "part_of", direction: "out", other: { id: p.id, kind: "project", title: "C" } }),
        expect.objectContaining({ relation: "attached_to", direction: "in", other: { id: img.id, kind: "image", title: "Sketch" } }),
      ]),
    );
    expect(d!.images).toEqual([{ id: img.id, title: "Sketch", file: { key: "a/2026/12/x.jpg", thumb_key: "a/2026/12/x.jpg.thumb.jpg", mime: "image/jpeg" } }]);
  });

  it("unknown or other-owner id → null", async () => {
    const b = await repo.createEntry("b", { kind: "task", title: "theirs" });
    expect(await buildEntryDetail(repo, "a", "nope")).toBeNull();
    expect(await buildEntryDetail(repo, "a", b.id)).toBeNull();
  });
});

describe("buildToday carry-over", () => {
  it("an open item scheduled for a past day (no due date) shows as overdue", async () => {
    await repo.createEntry("a", { kind: "task", title: "planned yesterday", scheduled_for: "2026-12-07" });
    await repo.createEntry("a", { kind: "task", title: "planned yesterday, done", scheduled_for: "2026-12-07", status: "done" });
    const t = await buildToday(repo, "a", TZ, NOW);
    expect(titles(t.overdue)).toEqual(["planned yesterday"]);
  });
});
