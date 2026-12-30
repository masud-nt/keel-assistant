import type { Hono } from "hono";
import { z } from "zod";
import { createAuth, googleReady, type Auth } from "../accounts/auth";
import { passwordCode } from "../accounts/codes";
import { block, details, forgetSessions, forgetTraces, invite, join, people, proof, save, spaceOf, withdraw, type Session } from "../accounts/members";
import type { Env } from "../env";
import { eraseFiles } from "../media/keys";
import { readBody, type Deps } from "./app";
import { dailyLimit, ownerOnly, signedIn, type App, type C } from "./auth";

const DAY_MS = 86_400_000;
const Code = z.object({ code: z.string().max(40) });
const Name = z.object({ name: z.string().trim().max(80).default("") });
const Blocked = z.object({ blocked: z.boolean() });

/** Signing in, joining, and looking after the people who joined. Everything under /api/auth is Better Auth's own. */
export function accounts(app: Hono<App>, deps: Deps): void {
  const erase = async (env: Env, userId: string) => {
    const space = await spaceOf(env, userId);
    if (space) {
      await deps.store(env).erase(space);
      await eraseFiles(env.MEDIA, space);
    }
    await forgetTraces(env, userId, space);
  };
  const made = new WeakMap<object, Auth>();
  const authFor = (c: C): Auth => {
    let auth = made.get(c.env);
    if (!auth) made.set(c.env, (auth = createAuth(c.env, { erase: (id) => erase(c.env, id), later: (work) => c.executionCtx.waitUntil(work) })));
    return auth;
  };
  const me = async (c: C, s: Session) => {
    const { password, google, used } = await details(c.env, s);
    return c.json({ user: { id: s.userId, name: s.name, email: s.email, joined: s.joined }, access: s.access, password, google, today: { used, limit: s.access === "owner" ? null : dailyLimit(c.env) } });
  };

  app.get("/health", (c) => c.json({ ok: true, version: 2, google: googleReady(c.env), invites: c.env.INVITE_ONLY !== "0" }));

  // Whoever finds a phone unlocked shouldn't be able to delete everything on it. Without a password to ask for,
  // signing in again has to do.
  app.post("/api/auth/delete-user", signedIn, async (c, next) => {
    const { password } = (await c.req.raw.clone().json().catch(() => ({}))) as { password?: unknown };
    if (password) return next();
    const known = await proof(c.env, c.var.session.token);
    if (known.password) return c.json({ code: "INVALID_PASSWORD", message: "Password required" }, 400);
    if (Date.now() - known.since > DAY_MS) return c.json({ code: "SESSION_NOT_FRESH", message: "Sign in again first" }, 400);
    return next();
  });
  app.all("/api/auth/*", async (c) => {
    const res = await authFor(c).handler(c.req.raw);
    if (c.req.method !== "GET") forgetSessions();
    return res;
  });

  app.get("/me", signedIn, (c) => me(c, c.var.session));
  app.post("/join", signedIn, async (c) => {
    const { code } = await readBody(c, Code);
    const result = await join(c.env, c.var.session, code);
    if (result !== "ok") return c.json({ error: result }, result === "too_many" ? 429 : 400);
    const space = (await spaceOf(c.env, c.var.session.userId))!;
    const access = c.var.session.access === "none" ? (space === c.env.OWNER_ID ? "owner" : "member") : c.var.session.access;
    return me(c, { ...c.var.session, access, space });
  });

  app.use("/people/*", signedIn, ownerOnly);
  app.get("/people", signedIn, ownerOnly, async (c) => c.json(await people(c.env)));
  app.post("/people/invites", async (c) => c.json(await invite(c.env, (await readBody(c, Name)).name)));
  app.delete("/people/invites/:id", async (c) => {
    await withdraw(c.env, c.req.param("id"));
    return c.json({ ok: true });
  });
  app.post("/people/:id/block", async (c) => {
    const { blocked } = await readBody(c, Blocked);
    return (await block(c.env, c.req.param("id"), blocked)) ? c.json({ ok: true }) : c.json({ error: "not_possible" }, 400);
  });
  app.post("/people/:id/reset", async (c) => {
    const id = c.req.param("id");
    if (!(await spaceOf(c.env, id))) return c.json({ error: "not_found" }, 404);
    const made = await passwordCode(id);
    await save(c.env, made.save);
    return c.json({ code: made.code, expires: made.expires });
  });
}
