import { ApiError } from "../api/http";

/** "current" is a password that exists already, "password" one that is being chosen. */
export type FormField = "name" | "email" | "password" | "current" | "code";
export type Wrong = Partial<Record<FormField, string>>;

const NOT_AN_EMAIL = "That doesn't look like an email address.";
const TOO_SHORT = "Use at least 8 characters.";

/** What to correct before the server is asked. Only looks at the fields that are given. */
export function wrongIn(form: Partial<Record<FormField, string>>): Wrong {
  const wrong: Wrong = {};
  if (form.name !== undefined && !form.name.trim()) wrong.name = "What should Keel call you?";
  if (form.email !== undefined && !/^\S+@\S+\.\S+$/.test(form.email.trim())) wrong.email = NOT_AN_EMAIL;
  if (form.password !== undefined && form.password.length < 8) wrong.password = TOO_SHORT;
  if (form.current !== undefined && !form.current) wrong.current = "Enter your password.";
  if (form.code !== undefined && !form.code.trim()) wrong.code = "Enter the code.";
  return wrong;
}

const REFUSALS: Record<string, { field?: FormField; text: string }> = {
  USER_ALREADY_EXISTS: { field: "email", text: "There's already an account with this email. Sign in instead." },
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: { field: "email", text: "There's already an account with this email. Sign in instead." },
  email_taken: { field: "email", text: "Another account uses this email." },
  INVALID_EMAIL: { field: "email", text: NOT_AN_EMAIL },
  PASSWORD_TOO_SHORT: { field: "password", text: TOO_SHORT },
  PASSWORD_TOO_LONG: { field: "password", text: "That's too long. Use at most 128 characters." },
  INVALID_EMAIL_OR_PASSWORD: { field: "current", text: "Wrong email or password." },
  INVALID_PASSWORD: { field: "current", text: "That isn't your password." },
  INVALID_TOKEN: { field: "code", text: "This code isn't right, or it's older than a day." },
  SESSION_EXPIRED: { text: "To be safe, sign out and in again first." },
  SESSION_NOT_FRESH: { text: "To be safe, sign out and in again first." },
  bad_code: { field: "code", text: "This code isn't right, or it has been used already." },
  too_many: { text: "Too many tries. You can try again tomorrow." },
  other_account: { text: "That's a different account. To use it on this phone, choose “Use another account” first." },
  account_not_linked: { text: "There's already an account with this email. Sign in with your password, then connect Google under Account." },
  access_denied: { text: "Google wasn't allowed to sign you in." },
};

/** Why something didn't work, in words that say what to do. */
export function explain(e: unknown): { field?: FormField; text: string } {
  if (e instanceof ApiError) {
    if (e.status === 0) return { text: "Can't reach Keel. Check your connection and try again." };
    const known = REFUSALS[e.code ?? ""];
    if (known) return known;
    if (e.status === 429) return { text: "Too many tries. Wait a few minutes and try again." };
  }
  return { text: "Something went wrong. Try again in a moment." };
}

/** "abcdefgh" as "ABCD-EFGH", also while it is being typed. */
export function showInvite(typed: string): string {
  const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  return code.length > 4 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}
