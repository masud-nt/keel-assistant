import { ApiError, patiently, refuse, type FetchLike } from "../api/http";

/** "none" until an invite code has been used. */
export type Access = "owner" | "member" | "none" | "blocked";
export type Account = {
  user: { id: string; name: string; email: string; joined: string };
  access: Access;
  /** Whether there is a password. Someone who came through Google has none. */
  password: boolean;
  google: boolean;
  /** Messages sent today. No limit for the owner. */
  today?: { used: number; limit: number | null };
};
export type Device = { token: string; here: boolean; name: string; seen: string };
export type Person = { id: string; name: string; email: string; role: "owner" | "member"; joined: string; seen?: string; blocked: boolean; today: number };
export type Invite = { id: string; name: string; expires: string };
export type Code = { code: string; expires: string };

/** Where the browser goes when it is done. */
export const RETURN = "keel://signed-in";
const TIMEOUT = 20_000;

type Session = { token: string; updatedAt: string; userAgent?: string | null };
type User = { id: string; name: string; email: string; createdAt: string };

/** Everything about who is using the app. What they save goes through the other client. */
export function createAccountApi(baseUrl: string, fetchImpl: FetchLike) {
  const base = baseUrl.replace(/\/+$/, "");
  const call = <T>(method: string, path: string, token?: string, body?: unknown): Promise<T> =>
    patiently(TIMEOUT, undefined, async (signal) => {
      const headers = { "expo-origin": "keel://", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) };
      const res = await fetchImpl(base + path, { method, headers, signal, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return res.ok ? ((await res.json()) as T) : refuse(res);
    });
  const get = <T>(path: string, token?: string) => call<T>("GET", path, token);
  const post = <T>(path: string, token: string | undefined, body: unknown) => call<T>("POST", path, token, body);
  /** The page that asks Google and comes back to the app. */
  const google = async (path: string, token?: string): Promise<string> => {
    const { url } = await post<{ url?: string }>(path, token, { provider: "google", callbackURL: RETURN, errorCallbackURL: RETURN, disableRedirect: true });
    if (!url) throw new ApiError(-1, "no_url");
    return `${base}/api/auth/expo-authorization-proxy?authorizationURL=${encodeURIComponent(url)}`;
  };

  return {
    /** What this server offers. */
    offers: () => get<{ google?: boolean; invites?: boolean }>("/health"),

    signIn: async (p: { email: string; password: string }): Promise<string> => (await post<{ token: string }>("/api/auth/sign-in/email", undefined, { ...p, email: p.email.trim() })).token,
    async signUp(p: { name: string; email: string; password: string }): Promise<{ token: string; account: Account }> {
      const { token, user } = await post<{ token: string; user: User }>("/api/auth/sign-up/email", undefined, { ...p, name: p.name.trim(), email: p.email.trim() });
      return { token, account: { user: { id: user.id, name: user.name, email: user.email, joined: user.createdAt }, access: "none", password: true, google: false } };
    },
    /** With a code from the owner, since there are no emails yet. */
    resetPassword: (code: string, newPassword: string) => post("/api/auth/reset-password", undefined, { token: code.toUpperCase().replace(/[^A-Z0-9]/g, ""), newPassword }),
    signOut: (token: string) => post("/api/auth/sign-out", token, {}),
    googleSignIn: () => google("/api/auth/sign-in/social"),
    googleConnect: (token: string) => google("/api/auth/link-social", token),

    me: (token: string) => get<Account>("/me", token),
    join: (token: string, code: string) => post<Account>("/join", token, { code }),
    rename: (token: string, name: string) => post("/api/auth/update-user", token, { name: name.trim() }),
    changeEmail: (token: string, newEmail: string) => post("/api/auth/change-email", token, { newEmail: newEmail.trim() }),
    /** Signs out every other phone, and gives this one a new token. */
    changePassword: async (token: string, currentPassword: string, newPassword: string): Promise<string> =>
      (await post<{ token: string }>("/api/auth/change-password", token, { currentPassword, newPassword, revokeOtherSessions: true })).token,
    deleteAccount: (token: string, password?: string) => post("/api/auth/delete-user", token, password ? { password } : {}),

    async devices(token: string): Promise<Device[]> {
      const sessions = await get<Session[]>("/api/auth/list-sessions", token);
      return sessions
        .map((s) => ({ token: s.token, here: s.token === token, name: s.token === token ? "This phone" : (/Android [\d.]+; ([^;)]+)/.exec(s.userAgent ?? "")?.[1] ?? "Another device"), seen: s.updatedAt }))
        .sort((a, b) => Number(b.here) - Number(a.here) || (a.seen < b.seen ? 1 : -1));
    },
    signOutDevice: (token: string, device: string) => post("/api/auth/revoke-session", token, { token: device }),

    people: (token: string) => get<{ people: Person[]; invites: Invite[] }>("/people", token),
    invite: (token: string, name: string) => post<Code>("/people/invites", token, { name: name.trim() }),
    withdraw: (token: string, id: string) => call("DELETE", `/people/invites/${encodeURIComponent(id)}`, token),
    block: (token: string, id: string, blocked: boolean) => post(`/people/${encodeURIComponent(id)}/block`, token, { blocked }),
    resetCode: (token: string, id: string) => post<Code>(`/people/${encodeURIComponent(id)}/reset`, token, {}),
  };
}
export type AccountApi = ReturnType<typeof createAccountApi>;
