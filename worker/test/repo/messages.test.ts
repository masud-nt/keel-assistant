import { describe, it, expect, beforeEach } from "vitest";
import { freshDb } from "../helpers/surreal";
import { SurrealRepository } from "../../src/repo/surreal-repository";

let repo: SurrealRepository;
beforeEach(async () => {
  repo = new SurrealRepository(await freshDb());
});

describe("messages", () => {
  it("addMessage + recentMessages returns last n oldest→newest", async () => {
    for (const c of ["one", "two", "three"]) await repo.addMessage("a", { role: "user", content: c });
    const msgs = await repo.recentMessages("a", 2);
    expect(msgs.map((m) => m.content)).toEqual(["two", "three"]);
    expect(msgs[0].processed).toBe(true);
    expect(typeof msgs[0].id).toBe("string");
  });

  it("finishMessage stores receipt and processed=false→true", async () => {
    const m = await repo.addMessage("a", { role: "user", content: "x", processed: false });
    expect(m.processed).toBe(false);
    const receipt = { changes: [{ op: "created" as const, entry_id: "e1", kind: "task", title: "t" }], summary: "Saved: 1 task" };
    await repo.finishMessage("a", m.id, { processed: true, partial: true, receipt });
    const [got] = await repo.recentMessages("a", 1);
    expect(got.processed).toBe(true);
    expect(got.partial).toBe(true);
    expect(got.receipt).toEqual(receipt);
  });
});

describe("settings", () => {
  it('defaults tz "UTC"; putSettings persists', async () => {
    expect(await repo.getSettings("a")).toEqual({ tz: "UTC" });
    await repo.putSettings("a", { tz: "Asia/Dhaka", brief_time: "08:00" });
    expect(await repo.getSettings("a")).toEqual({ tz: "Asia/Dhaka", brief_time: "08:00" });
    await repo.putSettings("a", { review_time: "21:00" });
    expect(await repo.getSettings("a")).toEqual({ tz: "Asia/Dhaka", brief_time: "08:00", review_time: "21:00" });
  });
});

describe("kinds", () => {
  it("registerKind is idempotent and listKinds returns it", async () => {
    expect(await repo.registerKind("a", { name: "supplier", description: "A vendor", suggested_attrs: ["contact"] })).toEqual({ created: true });
    expect(await repo.registerKind("a", { name: "supplier", description: "again", suggested_attrs: [] })).toEqual({ created: false });
    expect(await repo.listKinds("a")).toEqual([{ name: "supplier", description: "A vendor", suggested_attrs: ["contact"] }]);
  });
});

describe("cause tagging", () => {
  it("createEntry with causeMessage writes a revision with before=null", async () => {
    const e = await repo.createEntry("a", { kind: "task", title: "t" }, undefined, { causeMessage: "m1" });
    const ch = await repo.changesByMessage("a", "m1");
    expect(ch.revisions).toHaveLength(1);
    expect(ch.revisions[0].entry_id).toBe(e.id);
    expect(ch.revisions[0].before).toBeNull();
    expect((ch.revisions[0].after as { title: string }).title).toBe("t");
  });

  it("link with causeMessage is returned by changesByMessage", async () => {
    const x = await repo.createEntry("a", { kind: "task", title: "x" });
    const y = await repo.createEntry("a", { kind: "project", title: "y" });
    const { id } = await repo.link("a", { from: x.id, to: y.id, relation: "part_of" }, { causeMessage: "m2" });
    await repo.registerKind("a", { name: "k2", description: "d", suggested_attrs: [] }, { causeMessage: "m2" });
    const ch = await repo.changesByMessage("a", "m2");
    expect(ch.links).toEqual([id]);
    expect(ch.kinds).toEqual(["k2"]);
  });
});

describe("owner isolation", () => {
  it("messages, settings and kinds are per owner", async () => {
    await repo.addMessage("b", { role: "user", content: "theirs" });
    await repo.putSettings("b", { tz: "Europe/Paris" });
    await repo.registerKind("b", { name: "secret", description: "d", suggested_attrs: [] });
    const e = await repo.createEntry("b", { kind: "task", title: "t" }, undefined, { causeMessage: "mb" });
    expect(await repo.recentMessages("a", 10)).toEqual([]);
    expect(await repo.getSettings("a")).toEqual({ tz: "UTC" });
    expect(await repo.listKinds("a")).toEqual([]);
    expect((await repo.changesByMessage("a", "mb")).revisions).toEqual([]);
    expect(e.id).toBeTruthy();
  });
});
