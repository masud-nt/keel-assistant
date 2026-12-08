import { describe, it, expect, beforeEach } from "vitest";
import { freshDb } from "../helpers/surreal";
import { SurrealRepository } from "../../src/repo/surreal-repository";

const dim = 768;
const unit = (i: number) => Array.from({ length: dim }, (_, j) => (j === i ? 1 : 0));
const mix = (i: number, k: number, w: number) =>
  Array.from({ length: dim }, (_, j) => (j === i ? 1 - w : j === k ? w : 0));

let repo: SurrealRepository;
beforeEach(async () => {
  repo = new SurrealRepository(await freshDb());
});

describe("searchSimilar", () => {
  it("ranks the nearest entry first", async () => {
    const near = await repo.createEntry("a", { kind: "idea", title: "near" }, mix(0, 1, 0.1));
    await repo.createEntry("a", { kind: "idea", title: "mid" }, mix(0, 1, 0.5));
    await repo.createEntry("a", { kind: "idea", title: "far" }, unit(1));
    const res = await repo.searchSimilar("a", unit(0), 3);
    expect(res.map((r) => r.entry.title)).toEqual(["near", "mid", "far"]);
    expect(res[0].entry.id).toBe(near.id);
    expect(res[0].score).toBeGreaterThan(res[1].score);
    expect(res[0].entry).not.toHaveProperty("embedding");
  });

  it("applies the kind filter", async () => {
    await repo.createEntry("a", { kind: "idea", title: "idea" }, unit(0));
    await repo.createEntry("a", { kind: "task", title: "task" }, mix(0, 1, 0.2));
    const res = await repo.searchSimilar("a", unit(0), 5, { kind: "task" });
    expect(res.map((r) => r.entry.title)).toEqual(["task"]);
  });

  it("excludes deleted entries", async () => {
    const gone = await repo.createEntry("a", { kind: "idea", title: "gone" }, unit(0));
    await repo.createEntry("a", { kind: "idea", title: "kept" }, mix(0, 1, 0.3));
    await repo.softDelete("a", gone.id);
    const res = await repo.searchSimilar("a", unit(0), 5);
    expect(res.map((r) => r.entry.title)).toEqual(["kept"]);
  });

  it("excludes other owners' entries", async () => {
    await repo.createEntry("b", { kind: "idea", title: "theirs" }, unit(0));
    await repo.createEntry("a", { kind: "idea", title: "mine" }, mix(0, 1, 0.4));
    const res = await repo.searchSimilar("a", unit(0), 5);
    expect(res.map((r) => r.entry.title)).toEqual(["mine"]);
  });
});
