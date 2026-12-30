import type { SyncResponse } from "@pa/shared";
import type { Account, AccountApi } from "../account/api";
import { createSession } from "../account/session";
import type { Api } from "../api/client";
import { ApiError } from "../api/http";
import { memoryStorage } from "../data/storage";
import { createCore } from "./core";
import { createHome } from "./home";

const account = (id: string): Account => ({ user: { id, name: id, email: `${id}@example.com`, joined: "2026-12-30T05:00:00.000Z" }, access: "member", password: true, google: false });
const answer: SyncResponse = { rejected: [], entries: [], links: [], messages: [], settings: { tz: "UTC" }, cursor: "1", more: false };
const settle = () => new Promise((r) => setTimeout(r, 5));

function setup(kept: string | null = null) {
  const log: string[] = [];
  let me: () => Promise<Account> = async () => account("mia");
  let sync: () => Promise<SyncResponse> = async () => answer;
  const accounts = { signIn: async () => "t1", me: () => me(), signOut: async (t: string) => void log.push(`tell server ${t}`) } as unknown as AccountApi;
  const session = createSession({ keep: { load: () => kept, save: (v) => void (kept = v) }, api: accounts });
  let n = 0;
  const home = createHome({
    session,
    accounts,
    open(id) {
      log.push(`open ${id}`);
      const core = createCore({ storage: memoryStorage(), api: () => ({ sync: () => sync() }) as unknown as Api, newId: () => `n${++n}`, read: async () => new ArrayBuffer(0) });
      return { core, close: () => void log.push(`close ${id}`) };
    },
    forget: (id) => void log.push(`forget ${id}`),
  });
  return { home, session, log, setMe: (f: typeof me) => (me = f), setSync: (f: typeof sync) => (sync = f), kept: () => kept };
}

it("opens the things of whoever signs in, also after a restart", async () => {
  const { home, session, log, kept } = setup();
  expect(home.store.getState().core).toBeUndefined();
  await session.signIn({ email: "mia@example.com", password: "p" });
  expect(home.store.getState().core).toBeDefined();
  // A new password brings a new token, which is no reason to start over.
  session.renew("t2");
  expect(log).toEqual(["open mia"]);
  expect(setup(kept()).log).toEqual(["open mia"]);
});

it("signing out leaves nothing of them on the phone", async () => {
  const { home, session, log } = setup();
  await session.signIn({ email: "mia@example.com", password: "p" });
  home.leave();
  expect(log).toEqual(["open mia", "tell server t1", "close mia", "forget mia"]);
  expect(home.store.getState().core).toBeUndefined();
});

it("when the server ends the session, their things wait for them", async () => {
  jest.spyOn(console, "warn").mockImplementation(() => {});
  const { home, session, log, setMe, setSync } = setup();
  await session.signIn({ email: "mia@example.com", password: "p" });
  setSync(async () => {
    throw new ApiError(401, "unauthorized");
  });
  setMe(async () => {
    throw new ApiError(401, "unauthorized");
  });
  await home.store.getState().core!.data.sync();
  await settle();
  expect(session.store.getState().expired).toBe(true);
  expect(log).toEqual(["open mia", "close mia"]);

  // Someone else has to say so first.
  setMe(async () => account("ben"));
  await expect(session.signIn({ email: "ben@example.com", password: "p" })).rejects.toMatchObject({ code: "other_account" });
  setMe(async () => account("mia"));
  await session.signIn({ email: "mia@example.com", password: "p" });
  expect(log.filter((l) => !l.startsWith("tell"))).toEqual(["open mia", "close mia", "open mia"]);
});

it("notices when access has been paused", async () => {
  const { home, session, setMe, setSync } = setup();
  await session.signIn({ email: "mia@example.com", password: "p" });
  setSync(async () => {
    throw new ApiError(403, "blocked");
  });
  setMe(async () => ({ ...account("mia"), access: "blocked" }));
  await home.store.getState().core!.data.sync();
  await settle();
  expect(session.store.getState().account?.access).toBe("blocked");
  expect(home.store.getState().core).toBeUndefined();
});
