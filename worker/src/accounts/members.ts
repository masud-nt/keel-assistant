import type { Env } from "../env";
import { SESSION_DAYS } from "./auth";
import { hashCode, makeCode, showCode, tidyCode } from "./codes";

const DAY_MS = 86_400_000;
const INVITE_DAYS = 14;
/** How long a session is believed without asking the database again. Blocking someone takes at most this long. */
const TRUST_MS = 60_000;
const CODE_TRIES = 10;
/** What the attempts at a code are counted under. */
const tries = (userId: string) => `join:${userId}`;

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
  if (trusted.size > 500) trusted.clear();
  trusted.set(token, { session, until: Date.now() + Math.min(TRUST_MS, left) });
  return session;
}

/** Counts one more for today, and returns how many that makes. Undefined, and nothing counted, when the limit is reached. */
export async function count(env: Env, who: string, limit?: number): Promise<number | undefined> {
  const n = await env.ACCOUNTS.prepare("INSERT INTO tally (who, day, n) VALUES (?1, ?2, 1) ON CONFLICT (who, day) DO UPDATE SET n = n + 1 WHERE ?3 IS NULL OR n < ?3 RETURNING n")
    .bind(who, today(), limit ?? null)
    .first<number>("n");
  return n ?? undefined;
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
    ]);
  } catch (e) {
    // Someone already has the data this code stood for.
    console.warn("code refused", e instanceof Error ? e.message : e);
  }
  forgetSessions();
  return (await env.ACCOUNTS.prepare("SELECT 1 AS ok FROM member WHERE user_id = ?").bind(s.userId).first()) ? "ok" : "bad_code";
}

export async function invite(env: Env, name: string, as: { role: "owner" | "member"; space?: string } = { role: "member" }): Promise<{ code: string; expires: string }> {
  const code = makeCode(8);
  const expires = iso(Date.now() + INVITE_DAYS * DAY_MS);
  await env.ACCOUNTS.prepare("INSERT INTO invite (id, code_hash, name, role, space, made_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), await hashCode(code), name, as.role, as.space ?? null, iso(), expires)
    .run();
  return { code: showCode(code), expires };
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
/** Whether someone has taken over the data from before accounts existed. */
export const isClaimed = async (env: Env): Promise<boolean> => !!(await env.ACCOUNTS.prepare("SELECT 1 AS ok FROM member WHERE space = ?").bind(env.OWNER_ID).first());
export const forgetCounts = (env: Env, userId: string, space: string | null) => env.ACCOUNTS.prepare("DELETE FROM tally WHERE who IN (?, ?)").bind(tries(userId), space ?? "").run();
