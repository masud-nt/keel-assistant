/** Codes that people read out or type: no I, L, O, 0 or 1. */
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function makeCode(length: number): string {
  let code = "";
  while (code.length < length) {
    // Values past the last full round would make some letters likelier than others.
    for (const b of crypto.getRandomValues(new Uint8Array(length))) if (b < 256 - (256 % LETTERS.length) && code.length < length) code += LETTERS[b % LETTERS.length];
  }
  return code;
}

/** "ABCD-EFGH" */
export const showCode = (code: string): string => `${code.slice(0, code.length / 2)}-${code.slice(code.length / 2)}`;
/** Undoes what people do to codes: spaces, dashes and small letters. */
export const tidyCode = (typed: string): string => typed.toUpperCase().replace(/[^A-Z0-9]/g, "");

export async function hashCode(code: string): Promise<string> {
  return Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code))).toString("hex");
}

/** SQL with its values apart: a Worker binds them, the command line writes them out. */
export type Statement = { sql: string; values: string[] };
/** A code to hand to someone. It counts once `save` has run. */
export type Code = { code: string; expires: string; save: Statement[] };

const INVITE_DAYS = 14;
const RESET_HOURS = 24;
const HOUR_MS = 3_600_000;
const iso = (ms = Date.now()) => new Date(ms).toISOString();

/** Lets one person join. With a space, they take over what is stored there. */
export async function inviteCode(name: string, as: { role: "owner" | "member"; space?: string } = { role: "member" }): Promise<Code> {
  const code = makeCode(8);
  const expires = iso(Date.now() + INVITE_DAYS * 24 * HOUR_MS);
  const values = [crypto.randomUUID(), await hashCode(code), name, as.role, as.space ?? "", iso(), expires];
  return { code: showCode(code), expires, save: [{ sql: "INSERT INTO invite (id, code_hash, name, role, space, made_at, expires_at) VALUES (?, ?, ?, ?, NULLIF(?, ''), ?, ?)", values }] };
}

/**
 * Lets someone choose a new password. There are no emails yet, so a person passes this on instead of a link.
 * It is stored the way Better Auth stores its own: what it is for, hashed. A new code ends the ones before it.
 */
export async function passwordCode(userId: string): Promise<Code> {
  const code = makeCode(10);
  const expires = iso(Date.now() + RESET_HOURS * HOUR_MS);
  const identifier = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`reset-password:${code}`))).toString("base64url");
  return {
    code: showCode(code),
    expires,
    save: [
      { sql: "DELETE FROM verification WHERE value = ?", values: [userId] },
      { sql: "INSERT INTO verification (id, identifier, value, expiresAt, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)", values: [crypto.randomUUID(), identifier, userId, expires, iso(), iso()] },
    ],
  };
}
