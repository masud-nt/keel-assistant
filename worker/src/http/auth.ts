import type { Context, MiddlewareHandler } from "hono";
import { count, findSession, isClaimed, uncount, type Session } from "../accounts/members";
import type { Env } from "../env";

/** Whose data a request works with. `firstApp` means it came with the key built into version 1. */
export type Who = { space: string; limited: boolean; firstApp?: true };
export type App = { Bindings: Env; Variables: { session: Session; who: Who } };
export type C = Context<App>;
type Guard = MiddlewareHandler<App>;

/** Constant-time string comparison (length leak only). */
export function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

const tokenOf = (c: C): string => /^Bearer (.+)$/.exec(c.req.header("Authorization") ?? "")?.[1] ?? "";
const isOps = (c: C): boolean => !!c.env.AUTH_TOKEN && safeEqual(tokenOf(c), c.env.AUTH_TOKEN);
const sessionOf = async (c: C): Promise<Session | undefined> => {
  const token = tokenOf(c);
  return token ? findSession(c.env, token, (work) => c.executionCtx.waitUntil(work)) : undefined;
};
const unknown = (c: C) => c.json({ error: "unauthorized" }, 401);

/** Anyone who is signed in, whether they have joined or not. */
export const signedIn: Guard = async (c, next) => {
  const session = await sessionOf(c);
  if (!session) return unknown(c);
  c.set("session", session);
  await next();
};

export const ownerOnly: Guard = async (c, next) => (c.var.session.access === "owner" ? next() : c.json({ error: "forbidden" }, 403));

/** The key for maintenance. It belongs to the server, not to a person. */
export const maintenance: Guard = async (c, next) => (isOps(c) ? next() : unknown(c));

/** People who have joined. Sets whose data they get. */
export const member: Guard = async (c, next) => {
  if (isOps(c)) {
    // It opened everything before accounts existed, and is built into the first app. That ends when the owner joins.
    if (c.env.ALLOW_DEV_OVERRIDES !== "1" && (await isClaimed(c.env))) return unknown(c);
    c.set("who", { space: c.env.OWNER_ID, limited: false, firstApp: true });
    return next();
  }
  const session = await sessionOf(c);
  if (!session) return unknown(c);
  if (session.access === "blocked") return c.json({ error: "blocked" }, 403);
  if (!session.space) return c.json({ error: "invite_needed" }, 403);
  c.set("who", { space: session.space, limited: session.access !== "owner" });
  await next();
};

export const dailyLimit = (env: Env): number => Number(env.DAILY_MESSAGES) || 50;

/** How many messages people had sent when they were last counted here. */
const sent = new Map<string, { day: number; n: number }>();

/**
 * Counts a request to the assistant (or `by`, when it costs more). False when this person has had their share for today.
 * The answer only waits for this when they may be close to it.
 */
export async function withinLimit(c: C, by = 1): Promise<boolean> {
  const { space, limited } = c.var.who;
  const limit = limited ? dailyLimit(c.env) : undefined;
  const day = Math.floor(Date.now() / 86_400_000);
  const last = sent.get(space);
  const counted = count(c.env, space, limit, by).then((n) => {
    const here = sent.get(space);
    sent.set(space, { day, n: Math.max(n ?? limit!, here?.day === day ? here.n : 0) });
    return n !== undefined;
  });
  if (limit !== undefined && !(last?.day === day && last.n < limit / 2)) return counted;
  // Counted here as well, or many at once would all see the same number.
  if (last) last.n += by;
  c.executionCtx.waitUntil(counted);
  return true;
}

/** What got no answer isn't counted. */
export const giveBack = (c: C, by = 1): void => c.executionCtx.waitUntil(uncount(c.env, c.var.who.space, by));
