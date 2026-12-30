import type { Env } from "../env";
import { SESSION_DAYS } from "./auth";
import { hashCode, inviteCode, tidyCode, type Statement } from "./codes";

const DAY_MS = 86_400_000;
/** How long a session is believed without asking the database again. Blocking someone takes at most this long. */
const TRUST_MS = 60_000;
const CODE_TRIES = 10;
/** What the attempts at a code, and someone's photos, are counted under. */
const tries = (userId: string) => `join:${userId}`;
export const photosOf = (space: string) => `photos:${space}`;

export type Access = "owner" | "member" | "none" | "blocked";
export type Session = {
  token: string;
  userId: string;
  name: string;
  email: string;
  joined: string;
  access: Access;
  /** Whose data this person works with. Missing until they have joined. */
  space?: string;
};
export type Person = { id: string; name: string; email: string; role: "owner" | "member"; joined: string; seen?: string; blocked: boolean; today: number };
export type Invite = { id: string; name: string; expires: string };

const iso = (ms = Date.now()) => new Date(ms).toISOString();
/** The free AI allowance starts again at midnight UTC, and so do these counts. */
const today = () => iso().slice(0, 10);

const trusted = new Map<string, { session: Session; until: number }>();
const bound = (env: Env, { sql, values }: Statement) => env.ACCOUNTS.prepare(sql).bind(...values);
/** Runs statements together or not at all. */
export const save = (env: Env, statements: Statement[]) => env.ACCOUNTS.batch(statements.map((s) => bound(env, s)));

/** Sessions are looked up again after anything that could have changed them. */
export const forgetSessions = (): void => trusted.clear();

/** Better Auth keeps the sessions. This reads them directly: one small query instead of its whole machinery on every request. */
export async function findSession(env: Env, token: string, later: (work: Promise<unknown>) => void): Promise<Session | undefined> {
  const known = trusted.get(token);
  if (known && known.until > Date.now()) return known.session;
  trusted.delete(token);
  const row = await env.ACCOUNTS.prepare(
    `SELECT s.userId, s.expiresAt, u.name, u.email, u.createdAt, m.space, m.role, m.blocked_at
     FROM session s JOIN user u ON u.id = s.userId LEFT JOIN member m ON m.user_id = s.userId WHERE s.token = ?`,
  )
    .bind(token)
    .first<{ userId: string; expiresAt: string; name: string; email: string; createdAt: string; space: string | null; role: "owner" | "member" | null; blocked_at: string | null }>();
  const left = row ? new Date(row.expiresAt).getTime() - Date.now() : 0;
  if (!row || left <= 0) return undefined;
  if (left < (SESSION_DAYS - 1) * DAY_MS) {
    later(env.ACCOUNTS.prepare("UPDATE session SET expiresAt = ?, updatedAt = ? WHERE token = ?").bind(iso(Date.now() + SESSION_DAYS * DAY_MS), iso(), token).run());
  }

  let { space, role } = row;
  if (!role && env.INVITE_ONLY === "0") {
    [space, role] = [row.userId, "member"];
    await env.ACCOUNTS.prepare("INSERT OR IGNORE INTO member (user_id, space, joined_at) VALUES (?1, ?1, ?2)").bind(row.userId, iso()).run();
  }
  const session: Session = {
    token,
    userId: row.userId,
    name: row.name,
    email: row.email,
    joined: row.createdAt,
    access: row.blocked_at ? "blocked" : (role ?? "none"),
    ...(space ? { space } : {}),
  };
  // Whoever hasn't joined yet may do so any moment, on another copy of the server that can't tell this one.
  if (session.access === "none") return session;
  if (trusted.size > 500) trusted.clear();
  trusted.set(token, { session, until: Date.now() + Math.min(TRUST_MS, left) });
  return session;
}

/** Counts one more for today (or several), and returns how many that makes. Undefined, and nothing counted, when the limit is reached. */
export async function count(env: Env, who: string, limit?: number, by = 1): Promise<number | undefined> {
  const n = await env.ACCOUNTS.prepare("INSERT INTO tally (who, day, n) VALUES (?1, ?2, ?4) ON CONFLICT (who, day) DO UPDATE SET n = n + ?4 WHERE ?3 IS NULL OR n < ?3 RETURNING n")
    .bind(who, today(), limit ?? null, by)
    .first<number>("n");
  return n ?? undefined;
}

/** Takes that back: what got no answer isn't counted. */
export const uncount = (env: Env, who: string, by = 1) => env.ACCOUNTS.prepare("UPDATE tally SET n = MAX(0, n - ?3) WHERE who = ?1 AND day = ?2").bind(who, today(), by).run();

/** What there is to go by when someone wants to do something that can't be undone. */
export async function proof(env: Env, token: string): Promise<{ password: boolean; since: number }> {
  const r = await env.ACCOUNTS.prepare("SELECT s.createdAt AS since, EXISTS (SELECT 1 FROM account a WHERE a.userId = s.userId AND a.providerId = 'credential') AS password FROM session s WHERE s.token = ?")
    .bind(token)
    .first<{ since: string; password: number }>();
  return { password: !r || !!r.password, since: r ? new Date(r.since).getTime() : 0 };
}

export async function details(env: Env, s: Session): Promise<{ password: boolean; google: boolean; used: number }> {
  const r = await env.ACCOUNTS.prepare(
    `SELECT EXISTS (SELECT 1 FROM account WHERE userId = ?1 AND providerId = 'credential') AS password,
            EXISTS (SELECT 1 FROM account WHERE userId = ?1 AND providerId = 'google') AS google,
            COALESCE((SELECT n FROM tally WHERE who = ?2 AND day = ?3), 0) AS used`,
  )
    .bind(s.userId, s.space ?? "", today())
    .first<{ password: number; google: number; used: number }>();
  return { password: !!r?.password, google: !!r?.google, used: r?.used ?? 0 };
}

/** Turns an account into a member. */
export async function join(env: Env, s: Session, typed: string): Promise<"ok" | "bad_code" | "too_many"> {
  if (s.access !== "none") return "ok";
  if (!(await count(env, tries(s.userId), CODE_TRIES))) return "too_many";
  const code = await hashCode(tidyCode(typed));
  const now = iso();
  try {
    // Together or not at all: a code that can't be turned into a membership stays unused.
    await env.ACCOUNTS.batch([
      env.ACCOUNTS.prepare("UPDATE invite SET used_by = ?, used_at = ? WHERE code_hash = ? AND used_by IS NULL AND expires_at > ?").bind(s.userId, now, code, now),
      env.ACCOUNTS.prepare("INSERT INTO member (user_id, space, role, joined_at) SELECT ?1, COALESCE(space, ?1), role, ?2 FROM invite WHERE code_hash = ?3 AND used_by = ?1").bind(s.userId, now, code),
      // Other codes for the same data are no good any more.
      env.ACCOUNTS.prepare("DELETE FROM invite WHERE used_by IS NULL AND space IN (SELECT space FROM member)"),
    ]);
  } catch (e) {
    // Someone already has the data this code stood for.
    console.warn("code refused", e instanceof Error ? e.message : e);
  }
  forgetSessions();
  return (await env.ACCOUNTS.prepare("SELECT 1 AS ok FROM member WHERE user_id = ?").bind(s.userId).first()) ? "ok" : "bad_code";
}

export async function invite(env: Env, name: string): Promise<{ code: string; expires: string }> {
  const made = await inviteCode(name);
  await save(env, made.save);
  return { code: made.code, expires: made.expires };
}

/** Withdraws a code nobody has used. */
export async function withdraw(env: Env, id: string): Promise<void> {
  await env.ACCOUNTS.prepare("DELETE FROM invite WHERE id = ? AND used_by IS NULL").bind(id).run();
}

export async function people(env: Env): Promise<{ people: Person[]; invites: Invite[] }> {
  const [members, open] = await env.ACCOUNTS.batch<Record<string, any>>([
    env.ACCOUNTS.prepare(
      `SELECT u.id, u.name, u.email, m.role, m.joined_at AS joined, m.blocked_at IS NOT NULL AS blocked,
              (SELECT MAX(updatedAt) FROM session WHERE userId = u.id) AS seen,
              COALESCE((SELECT n FROM tally WHERE who = m.space AND day = ?), 0) AS today
       FROM member m JOIN user u ON u.id = m.user_id ORDER BY m.role = 'owner' DESC, m.joined_at`,
    ).bind(today()),
    env.ACCOUNTS.prepare("SELECT id, name, expires_at AS expires FROM invite WHERE used_by IS NULL AND role = 'member' AND expires_at > ? ORDER BY made_at DESC").bind(iso()),
  ]);
  return {
    people: members.results.map((r) => ({ ...r, blocked: !!r.blocked, seen: r.seen ?? undefined }) as Person),
    invites: open.results as Invite[],
  };
}

/** Returns whether there was anyone to block. The owner can't be. */
export async function block(env: Env, userId: string, blocked: boolean): Promise<boolean> {
  const r = await env.ACCOUNTS.prepare("UPDATE member SET blocked_at = ? WHERE user_id = ? AND role != 'owner'").bind(blocked ? iso() : null, userId).run();
  forgetSessions();
  return r.meta.changes > 0;
}

export const spaceOf = (env: Env, userId: string): Promise<string | null> => env.ACCOUNTS.prepare("SELECT space FROM member WHERE user_id = ?").bind(userId).first<string>("space");
/** Whether someone has ever taken over the data from before accounts existed. It stays so when they leave. */
export const isClaimed = async (env: Env): Promise<boolean> =>
  !!(await env.ACCOUNTS.prepare("SELECT 1 AS yes FROM invite WHERE space = ?1 AND used_by IS NOT NULL UNION ALL SELECT 1 FROM member WHERE space = ?1 LIMIT 1").bind(env.OWNER_ID).first());
/** Removes what is left of someone beside their account: counts, and the name the owner wrote on their invite. */
export const forgetTraces = (env: Env, userId: string, space: string | null) =>
  save(env, [
    { sql: "DELETE FROM tally WHERE who IN (?, ?, ?)", values: [tries(userId), space ?? "", photosOf(space ?? "")] },
    { sql: "UPDATE invite SET name = '' WHERE used_by = ?", values: [userId] },
  ]);
