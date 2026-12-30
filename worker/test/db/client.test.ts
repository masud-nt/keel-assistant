import { describe, it, expect } from "vitest";
import { createDb, DbError, forgetTokens } from "../../src/db/client";
import { LOCAL, freshDb } from "../helpers/surreal";

const jwt = (exp: number) => `h.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.s`;
type Call = { method: string; auth: string | null };

/** A pretend server: `answers` are used up by queries; sign-ins always work. */
function server(answers: Array<Response | (() => Response)>, exp = Date.now() / 1000 + 3600) {
  const calls: Call[] = [];
  const fetchImpl = async (_url: unknown, init?: RequestInit) => {
    const { method } = JSON.parse(String(init!.body));
    calls.push({ method, auth: new Headers(init!.headers).get("Authorization") });
    if (method === "signin") return Response.json({ id: 1, result: jwt(exp) });
    const a = answers.shift()!;
    return typeof a === "function" ? a() : a;
  };
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}
const ok = (...result: unknown[]) => Response.json({ id: 1, result: result.map((r) => ({ status: "OK", result: r })) });
const conn = { url: "https://db.example/rpc", ns: "n", db: "d", user: "u", pass: "p", authLevel: "database" as const };

describe("database client", () => {
  it("signs in once, then uses one request per query", async () => {
    forgetTokens();
    const s = server([ok(1), ok(2)]);
    expect(await createDb(conn, s.fetchImpl).query("RETURN 1")).toEqual([1]);
    expect(await createDb(conn, s.fetchImpl).query("RETURN 2")).toEqual([2]);
    expect(s.calls.map((c) => c.method)).toEqual(["signin", "query", "query"]);
    expect(s.calls[0].auth).toBeNull();
    expect(s.calls[1].auth).toMatch(/^Bearer h\./);
  });
  it("shares one sign-in between queries that start together", async () => {
    forgetTokens();
    const s = server([ok(1), ok(2)]);
    const db = createDb(conn, s.fetchImpl);
    await Promise.all([db.query("a"), db.query("b")]);
    expect(s.calls.filter((c) => c.method === "signin")).toHaveLength(1);
  });
  it("signs in again when the token is about to run out or is refused", async () => {
    forgetTokens();
    const old = server([ok(1), ok(1)], Date.now() / 1000 + 30);
    const db = createDb(conn, old.fetchImpl);
    await db.query("a");
    await db.query("a");
    expect(old.calls.map((c) => c.method)).toEqual(["signin", "query", "signin", "query"]);
    forgetTokens();
    const refused = server([new Response("no", { status: 401 }), ok(5)]);
    expect(await createDb(conn, refused.fetchImpl).query("a")).toEqual([5]);
    expect(refused.calls.map((c) => c.method)).toEqual(["signin", "query", "signin", "query"]);
  });
  it("fails with the statement's real error, not the one about the rolled-back transaction", async () => {
    const db = createDb(await freshDb());
    await expect(db.query(`BEGIN; CREATE entry SET owner = "me"; CREATE entry SET owner = "me"; COMMIT;`)).rejects.toThrow(/kind/);
    await expect(db.query(`THROW "custom"`)).rejects.toBeInstanceOf(DbError);
  });
  it("passes values safely as parameters", async () => {
    const [v] = await createDb(await freshDb()).query(`RETURN $x`, { x: { a: ["'; DROP TABLE entry;", null, 1.5, "ü😀"] } });
    expect(v).toEqual({ a: ["'; DROP TABLE entry;", null, 1.5, "ü😀"] });
  });
  it("keeps text as text, even when it looks like a date, a record or an id", async () => {
    const x = { a: "2026-12-31", b: "person:abc", c: "018f3c3e-7b7a-7c3e-8f3e-7b7a7c3e8f3e", d: ["2026-12-31T10:00:00Z"] };
    const [v, types] = await createDb(await freshDb()).query(`RETURN $x; RETURN [type::of($x.a), type::of($x.b), type::of($x.c), type::of($x.d[0]), type::of($day)]`, { x, day: "2026-12-31" });
    expect(v).toEqual(x);
    expect(types).toEqual(["string", "string", "string", "string", "string"]);
  });
  it("replaces half an emoji, which would make the database refuse everything sent with it", async () => {
    const [v] = await createDb(await freshDb()).query(`RETURN $x`, { x: ["cut \ud83d", "\ude00 off", "typed \\ud83d", "whole 😀"] });
    expect(v).toEqual(["cut \ufffd", "\ufffd off", "typed \\ud83d", "whole 😀"]);
  });
  it("fails when the values don't arrive, instead of running without them", async () => {
    forgetTokens();
    const s = server([Response.json({ id: 1, result: [{ status: "ERR", result: "Could not decode" }, { status: "OK", result: null }, { status: "OK", result: [] }] })]);
    await expect(createDb(conn, s.fetchImpl).run("UPSERT x", { a: 1 })).rejects.toThrow(/decode/);
  });
  it("reports a wrong password without retrying forever", async () => {
    await expect(createDb({ ...LOCAL, ns: "test", db: "x", pass: "wrong" }).query("RETURN 1")).rejects.toThrow(/sign/i);
  });
});
