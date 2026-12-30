import { describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import type { Env } from "../../src/env";
import { hashPassword, verifyPassword } from "../../src/accounts/password";

const { HASHER } = env as unknown as Env;
const hasher = HASHER.getByName("test");

describe("password hashes", () => {
  it("are different every time, and only fit their own password", async () => {
    const [a, b] = await Promise.all([hasher.hash("correct horse"), hasher.hash("correct horse")]);
    expect(a).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(a).not.toBe(b);
    expect(await Promise.all([hasher.verify(a, "correct horse"), hasher.verify(b, "correct horse"), hasher.verify(a, "wrong horse")])).toEqual([true, true, false]);
  });
  it("treat the same letters typed on different keyboards as equal", async () => {
    expect(await verifyPassword({ hash: await hashPassword("Cafe\u0301 au lait"), password: "Café au lait" })).toBe(true);
  });
  it("made by Better Auth itself are accepted", async () => {
    // better-auth 1.7: hashPassword("correct horse")
    const theirs = "34d9366c39a8ceb80eb64d4b68655c38:71fbd216fffd22ae45b3e8ea051ac0cd954089d7e0ceb9b2a1ca366c1955a83ec763fb63f8fb6c9bfbd683f30ef331af0a01e8b807337546e019109c4a1400c0";
    expect(await hasher.verify(theirs, "correct horse")).toBe(true);
  });
  it("that are damaged never fit", async () => {
    for (const bad of ["", "abc", "00:", ":00", "zz:zz"]) expect(await hasher.verify(bad, "correct horse"), bad).toBe(false);
  });
});
