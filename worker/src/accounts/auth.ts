import { expo } from "@better-auth/expo";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { bearer } from "better-auth/plugins/bearer";
import type { Env } from "../env";

const DAY = 60 * 60 * 24;
export const SESSION_DAYS = 90;
/** The app's own links. Google sends people back through them. */
const APP = "keel://";

export type AuthHooks = {
  /** Removes everything someone has stored. Runs just before their account goes, which stays if this fails. */
  erase(userId: string): Promise<void>;
  /** Finishes work after the answer has been sent. */
  later(work: Promise<unknown>): void;
};

export const googleReady = (env: Env): boolean => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

export function authOptions(env: Env, hooks: AuthHooks) {
  const hasher = () => env.HASHER.getByName("passwords");
  return {
    appName: "Keel",
    baseURL: env.PUBLIC_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: env.ACCOUNTS,
    trustedOrigins: [APP],
    emailAndPassword: { enabled: true, minPasswordLength: 8, revokeSessionsOnPasswordReset: true, password: { hash: (password) => hasher().hash(password), verify: ({ hash, password }) => hasher().verify(hash, password) } },
    // Switched on by adding the two secrets.
    socialProviders: googleReady(env) ? { google: { clientId: env.GOOGLE_CLIENT_ID!, clientSecret: env.GOOGLE_CLIENT_SECRET!, prompt: "select_account" } } : {},
    account: {
      // Addresses aren't verified yet, so an account made with someone else's address must not get their Google sign-in.
      // Google is connected on the account page instead.
      accountLinking: { disableImplicitLinking: true, allowDifferentEmails: true },
    },
    // Reset codes and the like are kept as hashes only.
    verification: { storeIdentifier: "hashed" },
    // Nothing here asks for a session that has just begun. Deleting an account does, in http/accounts.ts.
    session: { expiresIn: SESSION_DAYS * DAY, updateAge: DAY, freshAge: 0 },
    user: {
      changeEmail: { enabled: true, updateEmailWithoutVerification: true },
      deleteUser: { enabled: true, beforeDelete: (user) => hooks.erase(user.id) },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 8 },
        "/sign-up/email": { window: 3600, max: 10 },
        "/reset-password": { window: 600, max: 8 },
        "/change-password": { window: 600, max: 8 },
        "/delete-user": { window: 600, max: 8 },
      },
    },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] }, backgroundTasks: { handler: hooks.later } },
    telemetry: { enabled: false },
    plugins: [expo(), bearer()],
  } satisfies BetterAuthOptions;
}

export const createAuth = (env: Env, hooks: AuthHooks) => betterAuth(authOptions(env, hooks));
export type Auth = ReturnType<typeof createAuth>;
