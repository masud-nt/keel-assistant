import { createStore } from "zustand/vanilla";
import type { AccountApi } from "../account/api";
import { stageOf, type AccountSession, type SessionState } from "../account/session";
import type { Core } from "./core";

type Options = {
  session: AccountSession;
  accounts: Pick<AccountApi, "signOut">;
  /** Opens what this phone has of someone. */
  open(userId: string): { core: Core; close(): void };
  /** Deletes what this phone has of someone. Called after `close`. */
  forget(userId: string): void;
};

/** Keeps exactly one person's things open: those of whoever is signed in. */
export function createHome({ session, accounts, open, forget }: Options) {
  const store = createStore<{ core?: Core }>(() => ({}));
  let current: { id: string; close(): void } | undefined;

  function follow(s: SessionState): void {
    const id = stageOf(s) === "in" ? s.account!.user.id : undefined;
    if (id === current?.id) return;
    const before = current;
    current = undefined;
    if (!id) store.setState({ core: undefined });
    before?.close();
    if (!id) return;
    const { core, close } = open(id);
    // The server doesn't let this phone in any more. Find out why, and show the page that fits.
    const unwatch = core.data.store.subscribe((now, then) => {
      if (now.sync.state === "denied" && then.sync.state !== "denied") void session.refresh();
    });
    current = {
      id,
      close: () => {
        unwatch();
        close();
      },
    };
    store.setState({ core });
  }
  follow(session.store.getState());
  session.store.subscribe(follow);

  return {
    store,
    /** Signs out, and takes everything of this person off the phone. */
    leave(): void {
      const { token, account } = session.store.getState();
      if (token) void accounts.signOut(token).catch(() => {});
      session.clear();
      if (account) forget(account.user.id);
    },
  };
}
export type Home = ReturnType<typeof createHome>;
