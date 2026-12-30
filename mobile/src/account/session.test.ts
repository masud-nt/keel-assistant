import { ApiError } from "../api/http";
import type { Account, AccountApi } from "./api";
import { createSession, stageOf, type Keep } from "./session";

const account = (access: Account["access"] = "member"): Account => ({ user: { id: "u1", name: "Mia", email: "mia@example.com", joined: "2026-12-30T05:00:00.000Z" }, access, password: true, google: false });

function keepIn(memory: { value: string | null }): Keep {
  return { load: () => memory.value, save: (v) => void (memory.value = v) };
}
function setup(api: Partial<AccountApi>, memory: { value: string | null } = { value: null }) {
  const session = createSession({ keep: keepIn(memory), api: api as AccountApi });
  return { session, memory, stage: () => stageOf(session.store.getState()) };
}

it("remembers who signed in after the app has been closed", async () => {
  const { session, memory, stage } = setup({ signIn: async () => "t1", me: async () => account() });
  expect(stage()).toBe("welcome");
  await session.signIn({ email: "mia@example.com", password: "p" });
  expect(stage()).toBe("in");
  const again = setup({}, memory);
  expect(again.stage()).toBe("in");
  expect(again.session.token()).toBe("t1");
  expect(again.session.store.getState().account?.user.name).toBe("Mia");
});

it("starts from the beginning when what was kept can't be read", () => {
  jest.spyOn(console, "warn").mockImplementation(() => {});
  expect(setup({}, { value: "{nonsense" }).stage()).toBe("welcome");
  const broken = createSession({
    keep: {
      load: () => {
        throw new Error("keystore lost its key");
      },
      save: () => {},
    },
    api: {} as AccountApi,
  });
  expect(stageOf(broken.store.getState())).toBe("welcome");
});

it("a new account waits for its invite code", async () => {
  const { session, stage } = setup({
    signUp: async () => ({ token: "t1", account: account("none") }),
    join: async (_t, code) => {
      if (code !== "GOOD") throw new ApiError(400, "bad_code");
      return account("member");
    },
  });
  await session.signUp({ name: "Mia", email: "mia@example.com", password: "p" });
  expect(stage()).toBe("join");
  await expect(session.join("BAD")).rejects.toMatchObject({ code: "bad_code" });
  expect(stage()).toBe("join");
  await session.join("GOOD");
  expect(stage()).toBe("in");
});

it("stays signed in without a connection, and stops when the server says so", async () => {
  let answer: () => Promise<Account> = async () => account();
  const { session, memory, stage } = setup({ signIn: async () => "t1", me: () => answer() });
  await session.signIn({ email: "mia@example.com", password: "p" });
  answer = async () => {
    throw new ApiError(0, "network");
  };
  await session.refresh();
  expect(stage()).toBe("in");
  answer = async () => {
    throw new ApiError(401, "unauthorized");
  };
  await session.refresh();
  expect(stage()).toBe("welcome");
  // It still knows who was here, so their things on this phone can wait for them.
  expect(session.store.getState()).toMatchObject({ expired: true, account: { user: { email: "mia@example.com" } } });
  expect(setup({}, memory).stage()).toBe("welcome");
  answer = async () => account("blocked");
  await session.signIn({ email: "mia@example.com", password: "p" });
  expect(stage()).toBe("join");
});

it("forgets everything on signing out", async () => {
  const { session, memory, stage } = setup({ signIn: async () => "t1", me: async () => account() });
  await session.signIn({ email: "mia@example.com", password: "p" });
  session.clear();
  expect(stage()).toBe("welcome");
  expect(session.store.getState()).toEqual({});
  expect(memory.value).toBeNull();
});

it("a late answer doesn't bring back someone who has signed out", async () => {
  let finish!: (a: Account) => void;
  const { session, stage } = setup({ signIn: async () => "t1", me: jest.fn(async () => account()) });
  await session.signIn({ email: "mia@example.com", password: "p" });
  const api = { me: () => new Promise<Account>((r) => (finish = r)) };
  const slow = createSession({ keep: keepIn({ value: JSON.stringify(session.store.getState()) }), api: api as unknown as AccountApi });
  const refreshing = slow.refresh();
  slow.clear();
  finish(account());
  await refreshing;
  expect(slow.store.getState()).toEqual({});
  expect(stage()).toBe("in");
});

describe("changing details", () => {
  const start = async (over: Partial<AccountApi>) => {
    const t = setup({ signIn: async () => "t1", me: async () => account(), ...over });
    await t.session.signIn({ email: "mia@example.com", password: "p" });
    return t;
  };
  it("shows a new name at once", async () => {
    let name = "Mia";
    const { session } = await start({ rename: async (_t, n) => void (name = n), me: async () => ({ ...account(), user: { ...account().user, name } }) });
    await session.rename("Mia R.");
    expect(session.store.getState().account?.user.name).toBe("Mia R.");
  });
  it("notices that an email belongs to someone else, which the server keeps to itself", async () => {
    let email = "mia@example.com";
    const { session } = await start({ changeEmail: async (_t, e) => void (email = e === "ben@example.com" ? email : e.trim()), me: async () => ({ ...account(), user: { ...account().user, email } }) });
    await expect(session.changeEmail("ben@example.com")).rejects.toMatchObject({ code: "email_taken" });
    await session.changeEmail(" Mia@New.com ");
    expect(session.store.getState().account?.user.email).toBe("Mia@New.com");
  });
  it("goes on with the new token after a new password", async () => {
    const { session, stage } = await start({ changePassword: async () => "t2" });
    await session.changePassword("old", "new");
    expect([session.token(), stage()]).toEqual(["t2", "in"]);
  });
});
