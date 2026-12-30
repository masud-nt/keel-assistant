import { ApiError } from "../api/http";
import { createAccountApi } from "./api";

const me = { user: { id: "u1", name: "Mia", email: "mia@example.com", joined: "2026-12-30T05:00:00.000Z" }, access: "member", password: true, google: false, today: { used: 2, limit: 60 } };
type Call = { url: string; init: RequestInit & { headers: Record<string, string> } };

function server(answer: (path: string, body: any) => [status: number, body: unknown]) {
  const calls: Call[] = [];
  const api = createAccountApi("https://keel.test", async (url, init) => {
    calls.push({ url, init: init as Call["init"] });
    const [status, body] = answer(url.replace("https://keel.test", ""), init.body ? JSON.parse(init.body as string) : undefined);
    return { ok: status < 400, status, json: async () => body } as Response;
  });
  return { api, calls };
}

it("signs in, and says where the request comes from", async () => {
  const { api, calls } = server(() => [200, { token: "t1", user: {} }]);
  expect(await api.signIn({ email: " Mia@example.com ", password: "secret words" })).toBe("t1");
  expect(calls[0].url).toBe("https://keel.test/api/auth/sign-in/email");
  expect(calls[0].init.headers).toMatchObject({ "expo-origin": "keel://", "Content-Type": "application/json" });
  expect(calls[0].init.headers).not.toHaveProperty("Authorization");
  // Spaces belong to a password, not to an address.
  expect(JSON.parse(calls[0].init.body as string)).toEqual({ email: "Mia@example.com", password: "secret words" });
});

it("knows a new account without asking again", async () => {
  const { api, calls } = server(() => [200, { token: "t1", user: { id: "u1", name: "Mia", email: "mia@example.com", createdAt: "2026-12-30T05:00:00.000Z" } }]);
  expect(await api.signUp({ name: "Mia", email: "mia@example.com", password: "secret words" })).toEqual({ token: "t1", account: { user: me.user, access: "none", password: true, google: false } });
  expect(calls).toHaveLength(1);
});

it("sends the token with everything else", async () => {
  const { api, calls } = server((path) => [200, path === "/people" ? { people: [], invites: [] } : me]);
  expect(await api.me("t1")).toEqual(me);
  await api.join("t1", "ABCD-EFGH");
  await api.people("t1");
  await api.block("t1", "u2", true);
  expect(calls.map((c) => [c.init.method, c.url.slice(17), c.init.headers.Authorization])).toEqual([
    ["GET", "/me", "Bearer t1"],
    ["POST", "/join", "Bearer t1"],
    ["GET", "/people", "Bearer t1"],
    ["POST", "/people/u2/block", "Bearer t1"],
  ]);
});

it("a new password brings a new token", async () => {
  const { api, calls } = server(() => [200, { token: "t2" }]);
  expect(await api.changePassword("t1", "old words", "new words")).toBe("t2");
  expect(JSON.parse(calls[0].init.body as string)).toEqual({ currentPassword: "old words", newPassword: "new words", revokeOtherSessions: true });
});

it("lists other phones by what they are", async () => {
  const { api } = server(() => [
    200,
    [
      { token: "t1", updatedAt: "2026-12-30T05:00:00.000Z", userAgent: "okhttp/4.12.0" },
      { token: "t9", updatedAt: "2026-12-30T06:00:00.000Z", userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10 Pro)" },
    ],
  ]);
  // This phone first.
  expect(await api.devices("t1")).toEqual([
    { token: "t1", here: true, name: "This phone", seen: "2026-12-30T05:00:00.000Z" },
    { token: "t9", here: false, name: "Pixel 10 Pro", seen: "2026-12-30T06:00:00.000Z" },
  ]);
});

it("passes on why something was refused, whoever refused it", async () => {
  const mine = server(() => [400, { error: "bad_code" }]).api;
  await expect(mine.join("t", "x")).rejects.toMatchObject({ status: 400, code: "bad_code" });
  const theirs = server(() => [401, { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" }]).api;
  await expect(theirs.signIn({ email: "a@b.c", password: "x" })).rejects.toMatchObject({ status: 401, code: "INVALID_EMAIL_OR_PASSWORD" });
  const offline = createAccountApi("https://keel.test", async () => {
    throw new TypeError("Network request failed");
  });
  await expect(offline.me("t")).rejects.toEqual(new ApiError(0, "network"));
});
