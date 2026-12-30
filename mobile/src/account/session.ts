import { createStore } from "zustand/vanilla";
import { ApiError } from "../api/http";
import type { Account, AccountApi } from "./api";

/** Who uses this phone. `expired` keeps their name after the server has ended the session, so they can come back to their things. */
export type SessionState = { token?: string; account?: Account; expired?: boolean };
/** Which pages can be seen. */
export type Stage = "welcome" | "join" | "in";
/** Where the session is kept while the app is closed. */
export type Keep = { load(): string | null; save(value: string | null): void };

export function stageOf({ token, account }: SessionState): Stage {
  if (!token || !account) return "welcome";
  return account.access === "owner" || account.access === "member" ? "in" : "join";
}

export function createSession({ keep, api }: { keep: Keep; api: AccountApi }) {
  function load(): SessionState {
    try {
      const s = JSON.parse(keep.load() ?? "{}") as SessionState;
      return s.account?.user?.id ? s : {};
    } catch (e) {
      // Android's keystore can lose its key, for example after a restore.
      console.warn("session unreadable", e instanceof Error ? e.message : e);
      return {};
    }
  }
  const store = createStore<SessionState>(load);
  function set(next: SessionState): void {
    keep.save(next.account ? JSON.stringify(next) : null);
    store.setState(next, true);
  }
  /** Runs something for whoever is signed in, and takes in the account it returns, unless they have left meanwhile. */
  async function update(work: (token: string) => Promise<Account>): Promise<void> {
    const { token } = store.getState();
    if (!token) return;
    const account = await work(token);
    if (store.getState().token === token) set({ token, account });
  }

  /** Signs in with a token the server gave out. */
  async function enter(token: string): Promise<void> {
    const account = await api.me(token);
    const { expired, account: before } = store.getState();
    if (expired && before && before.user.id !== account.user.id) {
      void api.signOut(token).catch(() => {});
      throw new ApiError(409, "other_account");
    }
    set({ token, account });
  }

  function renew(token: string): void {
    const { account } = store.getState();
    if (account) set({ token, account });
  }

  return {
    store,
    token: () => store.getState().token,
    enter,
    signIn: async (p: { email: string; password: string }) => enter(await api.signIn(p)),
    signUp: async (p: { name: string; email: string; password: string }) => set(await api.signUp(p)),
    join: (code: string) => update((token) => api.join(token, code)),
    /** Asks the server whether this person may still be here. Without an answer nothing changes. */
    async refresh(): Promise<void> {
      const { token } = store.getState();
      try {
        await update(api.me);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401 && token === store.getState().token) set({ account: store.getState().account, expired: true });
      }
    },
    rename: (name: string) =>
      update(async (token) => {
        await api.rename(token, name);
        return api.me(token);
      }),
    async changeEmail(email: string): Promise<void> {
      await update(async (token) => {
        await api.changeEmail(token, email);
        return api.me(token);
      });
      // The server says yes either way, so nobody can find out who has an account by trying addresses here.
      if (store.getState().account?.user.email.toLowerCase() !== email.trim().toLowerCase()) throw new ApiError(422, "email_taken");
    },
    async changePassword(current: string, next: string): Promise<void> {
      const token = store.getState().token;
      if (token) renew(await api.changePassword(token, current, next));
    },
    renew,
    clear: () => set({}),
  };
}
export type AccountSession = ReturnType<typeof createSession>;
