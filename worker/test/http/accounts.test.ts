import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import type { AssistantContext, Op } from "@pa/shared";
import { forgetSessions } from "../../src/accounts/members";
import { codeForOwner } from "../../src/accounts/owner";
import { createApp, type Deps } from "../../src/http/app";
import type { Env } from "../../src/env";
import { memoryStore } from "../helpers/memory-store";

const testEnv = env as unknown as Env;
const OPS = "ops-token";
const PASSWORD = "correct horse battery";
const at = "2026-12-30T05:00:00.000Z";
const context: AssistantContext = { now: "2026-12-30T11:00:00+06:00", tz: "Asia/Dhaka", items: [], projects: [], about: [], turns: [] };

let db: ReturnType<typeof memoryStore>;
let model = "up";
beforeEach(async () => {
  db = memoryStore();
  model = "up";
  await testEnv.ACCOUNTS.batch(["user", "invite", "tally", "verification", "rateLimit"].map((t) => testEnv.ACCOUNTS.prepare(`DELETE FROM "${t}"`)));
});
afterEach(() => vi.restoreAllMocks());

const deps: Deps = {
  store: () => db.store,
  embed: async (_e, texts) => texts.map(() => [0.1]),
  transcribe: async () => {
    if (model === "down") throw new Error("down");
    return "hello";
  },
  migrate: async () => {},
  call: () =>
    async function* () {
      if (model === "down") throw new Error("down");
      yield { text: "Hi." };
    },
};

type Options = { method?: string; token?: string; body?: unknown; env?: Partial<Env>; ip?: string; headers?: Record<string, string> };
async function call(path: string, o: Options = {}): Promise<{ status: number; body: any; headers: Headers }> {
  const ctx = createExecutionContext();
  const res = await createApp(deps).request(
    path.startsWith("http") ? path : `http://keel.test${path}`,
    {
      method: o.method ?? (o.body === undefined ? "GET" : "POST"),
      redirect: "manual",
      headers: { "CF-Connecting-IP": o.ip ?? "203.0.113.7", ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}), ...(o.body === undefined ? {} : { "Content-Type": "application/json" }), ...o.headers },
      ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }),
    },
    { ...testEnv, PUBLIC_URL: "http://keel.test", BETTER_AUTH_SECRET: "test-secret-that-is-long-enough-000", AUTH_TOKEN: OPS, OWNER_ID: "me", ASSISTANT_MODELS: "m1", VISION_MODEL: "v1", DAILY_MESSAGES: "3", ...o.env } as unknown as Env,
    ctx,
  );
  const text = await res.text();
  await waitOnExecutionContext(ctx);
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    // Not JSON: a stream or a file.
  }
  return { status: res.status, body, headers: res.headers };
}

const signUp = async (name: string, env?: Partial<Env>) => {
  const r = await call("/api/auth/sign-up/email", { body: { name, email: `${name}@Example.com`, password: PASSWORD }, env });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.token as string;
};
const signIn = (name: string, password = PASSWORD) => call("/api/auth/sign-in/email", { body: { email: `${name}@example.com`, password } });
/** What `pnpm --filter worker owner-code` does with the owner's Cloudflare login. */
const ownerCode = () => codeForOwner("me", async ({ sql, values }) => (await testEnv.ACCOUNTS.prepare(sql).bind(...values).all()).results);
/** The owner, who took over the data from before accounts existed. */
async function owner(): Promise<string> {
  const token = await signUp("olive");
  expect((await call("/join", { token, body: { code: (await ownerCode()).code } })).status).toBe(200);
  return token;
}
async function member(by: string, name: string): Promise<string> {
  const token = await signUp(name);
  const { code } = (await call("/people/invites", { token: by, body: { name } })).body;
  expect((await call("/join", { token, body: { code } })).status).toBe(200);
  return token;
}
const task = (id: string, title: string): Op => ({ t: "entry", id, set: { kind: "task", title }, at });
/** As if someone had signed in two days ago. */
const age = async (name: string) => {
  await testEnv.ACCOUNTS.prepare("UPDATE session SET createdAt = ? WHERE userId = (SELECT id FROM user WHERE name = ?)").bind(new Date(Date.now() - 2 * 86_400_000).toISOString(), name).run();
};
const sync = (token: string, ops: Op[] = []) => call("/sync", { token, body: { cursor: null, ops } });
const titles = async (token: string) => ((await sync(token)).body.entries as Array<{ title: string }>).map((e) => e.title);
const chat = (token: string) => call("/chat", { token, body: { mode: "chat", text: "hi", context } });

describe("signing up and joining", () => {
  it("a new account can sign in, but needs a code before it can store anything", async () => {
    const token = await signUp("mia");
    expect((await call("/me", { token })).body).toMatchObject({ user: { name: "mia", email: "mia@example.com" }, access: "none", password: true, google: false });
    for (const r of [await sync(token), await chat(token), await call("/upload", { method: "POST", token, body: 1 }), await call("/files/me/2026/12/x.jpg", { token })]) expect([r.status, r.body.error]).toEqual([403, "invite_needed"]);

    const by = await owner();
    const { code } = (await call("/people/invites", { token: by, body: { name: "Mia" } })).body;
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const joined = await call("/join", { token, body: { code: ` ${code.toLowerCase().replace("-", " ")} ` } });
    expect([joined.status, joined.body.access]).toEqual([200, "member"]);
    expect((await sync(token)).status).toBe(200);
  });
  it("a code works once, not after its time, and not when made up", async () => {
    const by = await owner();
    const { code } = (await call("/people/invites", { token: by, body: { name: "one" } })).body;
    const [mia, leo] = [await signUp("mia"), await signUp("leo")];
    expect((await call("/join", { token: mia, body: { code } })).status).toBe(200);
    expect((await call("/join", { token: mia, body: { code } })).status).toBe(200); // Joining again changes nothing.
    const again = await call("/join", { token: leo, body: { code } });
    expect([again.status, again.body.error]).toEqual([400, "bad_code"]);
    const old = (await call("/people/invites", { token: by, body: { name: "old" } })).body.code;
    await testEnv.ACCOUNTS.prepare(`UPDATE invite SET expires_at = '2020-01-01T00:00:00.000Z' WHERE used_by IS NULL`).run();
    expect((await call("/join", { token: leo, body: { code: old } })).body.error).toBe("bad_code");
    expect((await call("/join", { token: leo, body: { code: "AAAA-AAAA" } })).body.error).toBe("bad_code");
    expect((await sync(leo)).status).toBe(403);
  });
  it("is known everywhere at once", async () => {
    const token = await signUp("mia");
    expect((await sync(token)).status).toBe(403);
    // The code was used on another copy of the server, which this one hears nothing about.
    await testEnv.ACCOUNTS.prepare("INSERT INTO member (user_id, space, joined_at) SELECT id, id, '2026-12-30T05:00:00.000Z' FROM user").run();
    expect((await sync(token)).status).toBe(200);
  });
  it("stops people who keep guessing", async () => {
    const token = await signUp("eve");
    const tries = [];
    for (let i = 0; i < 12; i++) tries.push((await call("/join", { token, body: { code: `AAAA-AAA${i % 8 + 2}` } })).status);
    expect(tries.slice(0, 10)).toEqual(Array(10).fill(400));
    expect(tries.slice(10)).toEqual([429, 429]);
  });
  it("needs no code once sign-up is open", async () => {
    const token = await signUp("mia");
    const r = await call("/sync", { token, body: { cursor: null, ops: [] }, env: { INVITE_ONLY: "0" } });
    expect(r.status).toBe(200);
    expect((await sync(token)).status).toBe(200);
  });
  it("refuses a wrong password, a second account for an address, and a weak password", async () => {
    await signUp("mia");
    const wrong = await signIn("mia", "wrong password");
    expect([wrong.status, wrong.body.code]).toEqual([401, "INVALID_EMAIL_OR_PASSWORD"]);
    expect((await signIn("nobody")).body.code).toBe("INVALID_EMAIL_OR_PASSWORD");
    expect((await call("/api/auth/sign-up/email", { body: { name: "x", email: "MIA@example.com", password: PASSWORD } })).body.code).toMatch(/^USER_ALREADY_EXISTS/);
    expect((await call("/api/auth/sign-up/email", { body: { name: "x", email: "x@example.com", password: "short" } })).body.code).toBe("PASSWORD_TOO_SHORT");
  });
  it("slows down password guessing from one place", async () => {
    await signUp("mia");
    const tries = [];
    for (let i = 0; i < 10; i++) tries.push((await signIn("mia", `guess number ${i}`)).status);
    expect(tries.slice(0, 8)).toEqual(Array(8).fill(401));
    expect(tries.slice(8)).toEqual([429, 429]);
  });
});

describe("sessions", () => {
  it("only a live session opens anything", async () => {
    const token = await owner();
    for (const bad of [undefined, "", "nonsense", `${token}x`]) for (const path of ["/me", "/people", "/files/me/x"]) expect((await call(path, { token: bad })).status, `${path} ${bad}`).toBe(401);
    expect((await sync("nonsense")).status).toBe(401);
    await call("/api/auth/sign-out", { token, body: {} });
    expect((await sync(token)).status).toBe(401);
  });
  it("lists the phones someone is signed in on, and signs one out", async () => {
    const first = await owner();
    const second = (await signIn("olive")).body.token as string;
    const list = (await call("/api/auth/list-sessions", { token: first })).body as Array<{ token: string }>;
    expect(list.map((s) => s.token).sort()).toEqual([first, second].sort());
    await call("/api/auth/revoke-session", { token: first, body: { token: second } });
    expect([(await sync(second)).status, (await sync(first)).status]).toEqual([401, 200]);
  });
  it("still lists the phones when signing in was long ago", async () => {
    const token = await owner();
    await age("olive");
    const r = await call("/api/auth/list-sessions", { token });
    expect([r.status, r.body.length]).toEqual([200, 1]);
  });
  it("ends when it expires, and is renewed by use", async () => {
    const token = await owner();
    const expires = async () => Date.parse((await testEnv.ACCOUNTS.prepare("SELECT expiresAt FROM session WHERE token = ?").bind(token).first<string>("expiresAt"))!);
    const set = async (d: Date) => {
      await testEnv.ACCOUNTS.prepare("UPDATE session SET expiresAt = ? WHERE token = ?").bind(d.toISOString(), token).run();
      forgetSessions();
    };
    await set(new Date(Date.now() + 5 * 86_400_000));
    await call("/me", { token });
    expect(await expires()).toBeGreaterThan(Date.now() + 89 * 86_400_000);
    await set(new Date(Date.now() - 1000));
    expect((await call("/me", { token })).status).toBe(401);
  });
});

describe("whose data is whose", () => {
  it("nobody sees or changes what belongs to someone else", async () => {
    const olive = await owner();
    const mia = await member(olive, "mia");
    await sync(olive, [task("aaa", "Olive's plan")]);
    await sync(mia, [task("bbb", "Mia's plan")]);
    expect([await titles(olive), await titles(mia)]).toEqual([["Olive's plan"], ["Mia's plan"]]);

    const up = await call("/upload", { method: "POST", token: mia, body: 1, headers: { "Content-Type": "image/jpeg" } });
    expect(up.status).toBe(201);
    expect((await call(`/files/${up.body.key}`, { token: mia })).status).toBe(200);
    expect((await call(`/files/${up.body.key}`, { token: olive })).status).toBe(404);
    const stolen = await call("/chat", { token: olive, body: { mode: "chat", text: "what is this", context, photos: [{ key: up.body.key, mime: "image/jpeg" }] } });
    expect(stolen.status).toBe(400);
  });
  it("the first owner takes over what was there before accounts, and the old key stops opening it", async () => {
    db.save("me", task("old", "From before"));
    expect(await titles(OPS)).toEqual(["From before"]);
    const spare = (await ownerCode()).code;
    const olive = await owner();
    expect((await call("/me", { token: olive })).body.access).toBe("owner");
    expect(await titles(olive)).toEqual(["From before"]);
    expect((await sync(OPS)).status).toBe(401);
    // It is still good for maintenance, but can't hand the data to anyone else.
    expect((await call("/admin/migrate", { token: OPS, body: {} })).status).toBe(200);
    const mia = await signUp("mia");
    expect((await call("/join", { token: mia, body: { code: spare } })).body.error).toBe("bad_code");
    expect((await call("/me", { token: mia })).body.access).toBe("none");
  });
  it("the old key stays closed when the owner deletes their account", async () => {
    const olive = await owner();
    expect((await call("/api/auth/delete-user", { token: olive, body: { password: PASSWORD } })).status).toBe(200);
    expect((await sync(OPS)).status).toBe(401);
  });
  it("no key gets a code for the owner over the web", async () => {
    // The old key is in the first app. A code would be worth as much as the owner's password.
    for (const path of ["/admin/owner-code", "/admin/owner-reset"]) expect((await call(path, { token: OPS, body: {} })).status, path).toBe(404);
    await owner();
    for (const path of ["/admin/owner-code", "/admin/owner-reset"]) expect((await call(path, { token: OPS, body: {} })).status, path).toBe(401);
  });
  it("whoever runs the server can give the owner a way back when they forget their password", async () => {
    expect(await ownerCode()).toMatchObject({ owner: undefined, code: expect.stringMatching(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/) });
    await owner();
    const { owner: name, code } = await ownerCode();
    expect(name).toBe("olive");
    expect((await call("/api/auth/reset-password", { body: { token: code.replace("-", ""), newPassword: "another made-up one" } })).status).toBe(200);
    expect((await signIn("olive", "another made-up one")).status).toBe(200);
    expect((await signIn("olive")).status).toBe(401);
  });
  it("no answer is kept in a cache on the phone, except photos", async () => {
    const mia = await member(await owner(), "mia");
    const kept = async (...args: Parameters<typeof call>) => (await call(...args)).headers.get("cache-control");
    expect(await kept("/me", { token: mia })).toBe("no-store");
    expect(await kept("/api/auth/list-sessions", { token: mia })).toBe("no-store");
    expect(await kept("/me", { token: "nonsense" })).toBe("no-store");
    expect(await kept("/api/auth/sign-in/email", { body: { email: "mia@example.com", password: PASSWORD } })).toBe("no-store");
    const up = await call("/upload", { method: "POST", token: mia, body: 1, headers: { "Content-Type": "image/jpeg" } });
    expect(await kept(`/files/${up.body.key}`, { token: mia })).toMatch(/^private/);
  });
  it("only maintenance reaches /admin", async () => {
    const olive = await owner();
    for (const token of [olive, undefined, "x"]) expect((await call("/admin/migrate", { token, body: {} })).status).toBe(401);
  });
});

describe("people", () => {
  it("are for the owner only", async () => {
    const mia = await member(await owner(), "mia");
    expect((await call("/people", { token: mia })).status).toBe(403);
    expect((await call("/people/invites", { token: mia, body: { name: "x" } })).status).toBe(403);
  });
  it("shows who joined and which codes are still open", async () => {
    const olive = await owner();
    await member(olive, "mia");
    await call("/people/invites", { token: olive, body: { name: "Leo" } });
    const r = (await call("/people", { token: olive })).body;
    expect(r.people).toMatchObject([{ name: "olive", role: "owner" }, { name: "mia", email: "mia@example.com", role: "member", blocked: false, today: 0 }]);
    expect(r.invites).toMatchObject([{ name: "Leo" }]);
    expect(JSON.stringify(r)).not.toMatch(/hash|password|token/i);
    expect((await call(`/people/invites/${r.invites[0].id}`, { method: "DELETE", token: olive })).status).toBe(200);
    expect((await call("/people", { token: olive })).body.invites).toEqual([]);
  });
  it("can be blocked and let back in, except the owner", async () => {
    const olive = await owner();
    const mia = await member(olive, "mia");
    const [me, her] = (await call("/people", { token: olive })).body.people;
    await call(`/people/${her.id}/block`, { token: olive, body: { blocked: true } });
    const r = await sync(mia);
    expect([r.status, r.body.error]).toEqual([403, "blocked"]);
    expect((await call("/me", { token: mia })).body.access).toBe("blocked");
    await call(`/people/${her.id}/block`, { token: olive, body: { blocked: false } });
    expect((await sync(mia)).status).toBe(200);
    expect((await call(`/people/${me.id}/block`, { token: olive, body: { blocked: true } })).status).toBe(400);
  });
  it("get a code from the owner when they forget their password", async () => {
    const olive = await owner();
    const mia = await member(olive, "mia");
    const her = (await call("/people", { token: olive })).body.people[1];
    const { code } = (await call(`/people/${her.id}/reset`, { token: olive, body: {} })).body;
    expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    const set = (token: string) => call("/api/auth/reset-password", { body: { token, newPassword: "a brand new one" } });
    expect((await set("AAAAAAAAAA")).body.code).toBe("INVALID_TOKEN");
    expect((await set(code.replace("-", ""))).status).toBe(200);
    expect((await set(code.replace("-", ""))).body.code).toBe("INVALID_TOKEN");
    expect([(await signIn("mia")).status, (await signIn("mia", "a brand new one")).status]).toEqual([401, 200]);
    expect((await sync(mia)).status).toBe(401);
  });
});

it("a new reset code replaces the one before", async () => {
  const olive = await owner();
  await member(olive, "mia");
  const her = (await call("/people", { token: olive })).body.people[1];
  const reset = async () => (await call(`/people/${her.id}/reset`, { token: olive, body: {} })).body.code.replace("-", "") as string;
  const [first, second] = [await reset(), await reset()];
  const set = (token: string) => call("/api/auth/reset-password", { body: { token, newPassword: "a brand new one" } });
  expect((await set(first)).body.code).toBe("INVALID_TOKEN");
  expect((await set(second)).status).toBe(200);
});

describe("the daily allowance", () => {
  it("holds when many messages come at once", async () => {
    const mia = await member(await owner(), "mia");
    expect((await chat(mia)).status).toBe(200);
    const burst = await Promise.all(Array.from({ length: 8 }, () => chat(mia)));
    expect(burst.filter((r) => r.status === 200)).toHaveLength(2);
  });
  it("doesn't count what got no answer", async () => {
    const mia = await member(await owner(), "mia");
    model = "down";
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (let i = 0; i < 5; i++) expect((await chat(mia)).body).toContain(`"e":"error"`);
    expect((await call("/transcribe", { method: "POST", token: mia, body: 1, headers: { "Content-Type": "audio/mp4" } })).status).toBe(500);
    model = "up";
    expect((await call("/me", { token: mia })).body.today.used).toBe(0);
    expect((await chat(mia)).status).toBe(200);
  });
  it("counts every minute of speech as a message, because it costs more than one", async () => {
    const mia = await member(await owner(), "mia");
    const speak = async (minutes: number) => {
      const ctx = createExecutionContext();
      const res = await createApp(deps).request("/transcribe", { method: "POST", headers: { Authorization: `Bearer ${mia}`, "Content-Type": "audio/mp4" }, body: new Uint8Array(minutes * 500_000 - 1) }, { ...testEnv, OWNER_ID: "me", DAILY_MESSAGES: "3" } as unknown as Env, ctx);
      await waitOnExecutionContext(ctx);
      return res.status;
    };
    const used = async () => (await call("/me", { token: mia })).body.today.used;
    expect([await speak(1), await used()]).toEqual([200, 1]);
    expect([await speak(2), await used()]).toEqual([200, 3]);
    expect([await speak(1), await used()]).toEqual([429, 3]);
  });
  it("covers photos too", async () => {
    const olive = await owner();
    const mia = await member(olive, "mia");
    const upload = (token: string, query = "") => call(`/upload${query}`, { method: "POST", token, body: 1, headers: { "Content-Type": "image/jpeg" } });
    const { key } = (await upload(mia)).body;
    await testEnv.ACCOUNTS.prepare("UPDATE tally SET n = 100 WHERE who LIKE 'photos:%'").run();
    const r = await upload(mia);
    expect([r.status, r.body.error]).toEqual([429, "daily_limit"]);
    // The small version belongs to a photo that was counted.
    expect((await upload(mia, `?thumb_of=${encodeURIComponent(key)}`)).status).toBe(201);
    expect((await upload(olive)).status).toBe(201);
    expect((await chat(mia)).status).toBe(200);
  });
  it("limits members, not the owner, and starts again each day", async () => {
    const olive = await owner();
    const mia = await member(olive, "mia");
    const answers = [];
    for (let i = 0; i < 4; i++) answers.push(await chat(mia));
    expect(answers.map((r) => r.status)).toEqual([200, 200, 200, 429]);
    expect(answers[3].body.error).toBe("daily_limit");
    expect((await call("/me", { token: mia })).body.today).toEqual({ used: 3, limit: 3 });
    expect((await call("/transcribe", { method: "POST", token: mia, body: 1, headers: { "Content-Type": "audio/mp4" } })).status).toBe(429);
    for (let i = 0; i < 4; i++) expect((await chat(olive)).status).toBe(200);
    expect((await call("/me", { token: olive })).body.today).toEqual({ used: 4, limit: null });
    await testEnv.ACCOUNTS.prepare("UPDATE tally SET day = '2020-01-01'").run();
    expect((await chat(mia)).status).toBe(200);
  });
});

describe("managing an account", () => {
  it("changes the name, the address and the password", async () => {
    const olive = await owner();
    const other = (await signIn("olive")).body.token as string;
    await call("/api/auth/update-user", { token: olive, body: { name: "Olive R" } });
    await call("/api/auth/change-email", { token: olive, body: { newEmail: "new@example.com" } });
    expect((await call("/me", { token: olive })).body.user).toMatchObject({ name: "Olive R", email: "new@example.com" });
    const change = (currentPassword: string) => call("/api/auth/change-password", { token: olive, body: { currentPassword, newPassword: "a brand new one", revokeOtherSessions: true } });
    expect((await change("wrong one")).body.code).toBe("INVALID_PASSWORD");
    const changed = await change(PASSWORD);
    expect(changed.status).toBe(200);
    // Changing the password signs out everywhere and hands this phone a new session.
    expect((await sync(other)).status).toBe(401);
    expect((await sync(changed.body.token)).status).toBe(200);
  });
  it("deleting it removes everything it stored, and nothing else", async () => {
    const olive = await owner();
    const mia = await member(olive, "mia");
    await sync(olive, [task("aaa", "Olive's plan")]);
    await sync(mia, [task("bbb", "Mia's plan")]);
    const { key } = (await call("/upload", { method: "POST", token: mia, body: 1, headers: { "Content-Type": "image/jpeg" } })).body;
    await chat(mia);

    expect((await call("/api/auth/delete-user", { token: mia, body: { password: "wrong one" } })).status).toBe(400);
    expect(await titles(mia)).toEqual(["Mia's plan"]);

    expect((await call("/api/auth/delete-user", { token: mia, body: { password: PASSWORD } })).status).toBe(200);
    expect((await sync(mia)).status).toBe(401);
    expect([...db.entries.values()].map((e) => e.title)).toEqual(["Olive's plan"]);
    expect(await testEnv.MEDIA.head(key)).toBeNull();
    const invites = (await testEnv.ACCOUNTS.prepare("SELECT name, used_by FROM invite ORDER BY made_at").all()).results;
    expect(invites).toEqual([{ name: "Owner", used_by: expect.any(String) }, { name: "", used_by: expect.any(String) }]);
    for (const table of ["session", "account", "member", "tally"]) {
      const rows = (await testEnv.ACCOUNTS.prepare(`SELECT * FROM ${table}`).all()).results;
      expect(JSON.stringify(rows), table).not.toContain("mia");
      expect(rows.length, table).toBeLessThanOrEqual(1);
    }
    expect((await signIn("mia")).status).toBe(401);
  });
  it("asks for the password, however fresh the session", async () => {
    const mia = await member(await owner(), "mia");
    const r = await call("/api/auth/delete-user", { token: mia, body: {} });
    expect([r.status, r.body.code]).toEqual([400, "INVALID_PASSWORD"]);
    expect((await sync(mia)).status).toBe(200);
  });
  it("without a password, it takes a session that has just begun", async () => {
    const mia = await member(await owner(), "mia");
    await testEnv.ACCOUNTS.prepare("UPDATE account SET providerId = 'google', password = NULL WHERE userId = (SELECT id FROM user WHERE name = 'mia')").run();
    await age("mia");
    const old = await call("/api/auth/delete-user", { token: mia, body: {} });
    expect([old.status, old.body.code]).toEqual([400, "SESSION_NOT_FRESH"]);
    await testEnv.ACCOUNTS.prepare("UPDATE session SET createdAt = ?").bind(new Date().toISOString()).run();
    expect((await call("/api/auth/delete-user", { token: mia, body: {} })).status).toBe(200);
    expect((await sync(mia)).status).toBe(401);
  });
  it("keeps the account when its data can't be removed", async () => {
    const olive = await owner();
    db.store.erase = async () => {
      throw new Error("database asleep");
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await call("/api/auth/delete-user", { token: olive, body: { password: PASSWORD } })).status).toBe(500);
    expect((await sync(olive)).status).toBe(200);
  });
});

describe("Google", () => {
  const google = { GOOGLE_CLIENT_ID: "id.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s" };
  const start = (env?: Partial<Env>, token?: string) =>
    call(token ? "/api/auth/link-social" : "/api/auth/sign-in/social", { token, env, body: { provider: "google", callbackURL: "keel://signed-in", errorCallbackURL: "keel://signed-in", disableRedirect: true } });
  /** What Google would answer. */
  const pretend = (profile: { sub: string; email: string; name: string }) =>
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith("https://oauth2.googleapis.com/token")) throw new Error(`unexpected ${url}`);
      const part = (x: object) => btoa(JSON.stringify(x)).replace(/=+$/, "");
      const now = Math.floor(Date.now() / 1000);
      const id_token = `${part({ alg: "RS256", kid: "k" })}.${part({ iss: "https://accounts.google.com", aud: google.GOOGLE_CLIENT_ID, iat: now, exp: now + 3600, email_verified: true, ...profile })}.sig`;
      return Response.json({ access_token: "a", id_token, expires_in: 3600, token_type: "Bearer", scope: "openid email profile" });
    });
  /** Goes the way the phone's browser goes, and returns the link that leads back into the app. */
  async function through(url: string): Promise<URL> {
    const proxy = await call(`/api/auth/expo-authorization-proxy?authorizationURL=${encodeURIComponent(url)}`, { env: google });
    expect([proxy.status, proxy.headers.get("Location")]).toEqual([302, url]);
    const state = new URL(url).searchParams.get("state")!;
    const cookie = proxy.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const back = await call(`/api/auth/callback/google?code=abc&state=${encodeURIComponent(state)}`, { env: google, headers: { Cookie: cookie } });
    return new URL(back.headers.get("Location")!);
  }
  const tokenIn = (link: URL) => decodeURIComponent(/session_token=([^;]+)/.exec(link.searchParams.get("cookie") ?? "")![1]).split(".")[0];

  it("is off until its keys are there", async () => {
    expect((await call("/health")).body).toEqual({ ok: true, version: 2, google: false, invites: true });
    expect((await start()).status).toBe(404);
    expect((await call("/health", { env: { ...google, INVITE_ONLY: "0" } })).body).toEqual({ ok: true, version: 2, google: true, invites: false });
  });
  it("signs in through the browser and back into the app", async () => {
    const { status, body } = await start(google);
    expect(status).toBe(200);
    const url = new URL(body.url);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_id: google.GOOGLE_CLIENT_ID, redirect_uri: "http://keel.test/api/auth/callback/google", code_challenge_method: "S256" });
    pretend({ sub: "g1", email: "gina@gmail.com", name: "Gina" });
    const link = await through(body.url);
    expect(`${link.protocol}//${link.host}`).toBe("keel://signed-in");
    const token = tokenIn(link);
    expect((await call("/me", { token })).body).toMatchObject({ user: { name: "Gina", email: "gina@gmail.com" }, access: "none", password: false, google: true });
  });
  it("doesn't open an account that only shares the address, but can be connected to it", async () => {
    const mia = await signUp("mia");
    pretend({ sub: "g2", email: "mia@example.com", name: "Mia" });
    const refused = await through((await start(google)).body.url);
    expect(refused.searchParams.get("error")).toBe("account_not_linked");
    expect(refused.searchParams.get("cookie") ?? "").not.toMatch(/session_token=[^;]/);

    const linked = await through((await start(google, mia)).body.url);
    expect(linked.searchParams.get("error")).toBeNull();
    expect((await call("/me", { token: mia })).body.google).toBe(true);
    expect((await call("/me", { token: tokenIn(await through((await start(google)).body.url)) })).body.user.email).toBe("mia@example.com");
  });
  it("only leads back into the app", async () => {
    const r = await call("/api/auth/sign-in/social", { env: google, body: { provider: "google", callbackURL: "https://evil.example/x" } });
    expect(r.status).toBe(403);
  });
});
