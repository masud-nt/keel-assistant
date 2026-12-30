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
