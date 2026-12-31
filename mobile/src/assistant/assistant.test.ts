import type { ChatRequest, Entry, StreamEvent } from "@pa/shared";
import { ApiError } from "../api/http";
import { createData } from "../data/data";
import { memoryStorage } from "../data/storage";
import { createAssistant } from "./assistant";

const AT = "2026-12-30T05:00:00.000Z";
const deck: Entry = { id: "deck", kind: "task", title: "Deck", status: "open", scheduled_for: "2026-12-30", created_at: AT, updated_at: AT };

function setup(...answers: Array<StreamEvent[] | Error>) {
  const requests: ChatRequest[] = [];
  let n = 0;
  let passed = 0;
  const storage = memoryStorage();
  storage.write({ entries: [deck], settings: { tz: "Asia/Dhaka" } });
  const data = createData({ storage, sync: async () => { throw new ApiError(0); }, now: () => new Date(Date.parse(AT) + passed + n++ * 1000), newId: () => `id${++n}`, schedule: () => {} });
  const uploads: string[] = [];
  const assistant = createAssistant({
    data,
    chat: async (req, onEvent) => {
      requests.push(req);
      const a = answers.shift() ?? [{ e: "text", d: "ok" }, { e: "done", model: "m" }];
      if (a instanceof Error) throw a;
      a.forEach(onEvent);
    },
    upload: async (p) => {
      uploads.push(p.uri);
      return { key: `k/${p.uri}`, thumb_key: `t/${p.uri}`, mime: "image/jpeg", width: p.width, height: p.height };
    },
  });
  const messages = () => [...data.get().messages.values()].sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  return { data, assistant, requests, uploads, messages, storage, wait: (hours: number) => (passed += hours * 3_600_000) };
}
const done: StreamEvent = { e: "done", model: "m", ms: 900 };

describe("sending a message", () => {
  it("applies what was said, keeps both sides, and can undo it", async () => {
    const t = setup([{ e: "action", action: { do: "done", id: "deck" } }, { e: "action", action: { do: "add", kind: "task", title: "Invoice", project: "Lumen", day: "tomorrow" } }, { e: "text", d: "Nice." }, done]);
    await t.assistant.send({ text: " deck is done, invoice lumen tomorrow " });
    const entries = [...t.data.get().entries.values()];
    expect(entries.map((e) => [e.title, e.status, e.scheduled_for])).toEqual([["Deck", "done", "2026-12-30"], ["Lumen", undefined, undefined], ["Invoice", "open", "2026-12-31"]]);
    const [user, reply] = t.messages();
    expect([user.role, user.content, user.state]).toEqual(["user", "deck is done, invoice lumen tomorrow", undefined]);
    expect([reply.role, reply.content, reply.receipt?.changes.map((c) => c.op)]).toEqual(["assistant", "Nice.", ["completed", "created", "created"]]);
    expect(t.assistant.store.getState().draft).toBeUndefined();

    t.assistant.undo(reply.id);
    expect([...t.data.get().entries.values()].filter((e) => !e.deleted_at).map((e) => [e.title, e.status])).toEqual([["Deck", "open"]]);
    expect(t.data.get().messages.get(reply.id)?.receipt?.undone).toBe(true);
  });
  it("files what is added on a project's page under that project", async () => {
    const t = setup([{ e: "action", action: { do: "add", kind: "task", title: "Call the printer", day: "tomorrow" } }, done]);
    t.data.apply([{ t: "entry", id: "lumen", set: { kind: "project", title: "Lumen" }, at: AT }]);
    await t.assistant.send({ text: "call the printer tomorrow", focusId: "lumen" });
    expect(t.messages()[1].receipt?.changes).toMatchObject([{ op: "created", title: "Call the printer", project: "Lumen" }]);
  });
  it("shows what is happening while the answer arrives", async () => {
    const t = setup([{ e: "action", action: { do: "done", id: "deck" } }, { e: "text", d: "Ni" }, { e: "text", d: "ce." }, done]);
    const seen: string[] = [];
    t.assistant.store.subscribe((s) => s.draft && seen.push(`${s.draft.changes.length}:${s.draft.text}`));
    await t.assistant.send({ text: "deck done" });
    expect(seen).toEqual(["0:", "1:", "1:Ni", "1:Nice."]);
  });
  it("sends the earlier conversation along, without the new message", async () => {
    const t = setup([{ e: "action", action: { do: "done", id: "deck" } }, done]);
    await t.assistant.send({ text: "deck done" });
    await t.assistant.send({ text: "and now?" });
    expect(t.requests[1].context.turns).toEqual([{ role: "user", text: "deck done" }, { role: "assistant", text: expect.stringMatching(/deck/i) }]);
    expect(t.requests[1].text).toBe("and now?");
  });
  it("answers one message at a time, in order", async () => {
    const t = setup();
    await Promise.all([t.assistant.send({ text: "one" }), t.assistant.send({ text: "two" })]);
    expect(t.requests.map((r) => r.text)).toEqual(["one", "two"]);
    expect(t.messages().map((m) => m.content)).toEqual(["one", "ok", "two", "ok"]);
  });
  it("still answers after finding nothing to do, as it does whenever the app opens", async () => {
    const t = setup();
    await t.assistant.resume();
    await t.assistant.send({ text: "one" });
    await t.assistant.resume();
    await t.assistant.send({ text: "two" });
    expect(t.requests.map((r) => r.text)).toEqual(["one", "two"]);
  });
  it("uploads photos and files them with what they are about", async () => {
    const t = setup([{ e: "action", action: { do: "photo", n: 1, title: "Receipt, $40", text: "TOTAL 40" } }, { e: "action", action: { do: "add", kind: "task", title: "Expense the receipt" } }, done]);
    await t.assistant.send({ text: "expense this", photos: [{ uri: "a", thumb: "b", width: 10, height: 20 }] });
    expect(t.requests[0].photos).toEqual([{ key: "k/a", mime: "image/jpeg" }]);
    const image = [...t.data.get().entries.values()].find((e) => e.kind === "image")!;
    expect(image).toMatchObject({ title: "Receipt, $40", body: "TOTAL 40", attrs: { file: { key: "k/a", thumb_key: "t/a" } } });
    expect([...t.data.get().links.values()][0]).toMatchObject({ from: image.id, relation: "attached_to" });
  });
});

describe("when it can't answer", () => {
  it("keeps the message and answers it later", async () => {
    const t = setup(new ApiError(0, "network"));
    await t.assistant.send({ text: "call Karim" });
    expect(t.messages()).toMatchObject([{ content: "call Karim", state: "queued", problem: "offline" }]);
    await t.assistant.resume();
    expect(t.messages().map((m) => [m.content, m.state])).toEqual([["call Karim", undefined], ["ok", undefined]]);
  });
  it("reads days from when a message was written, however long it had to wait", async () => {
    // Written on Wednesday at 11:00, answered on Thursday at 7:00.
    const t = setup(new ApiError(429, "daily_limit"), new ApiError(0, "network"), [{ e: "action", action: { do: "add", kind: "task", title: "Call the bank", remind: "tomorrow at 9" } }, done]);
    await t.assistant.send({ text: "remind me to call the bank tomorrow at 9" });
    t.wait(10);
    await t.assistant.resume();
    t.wait(10);
    await t.assistant.resume();
    expect(t.requests.map((r) => r.context.now.slice(0, 13))).toEqual(["2026-12-30T11", "2026-12-30T11", "2026-12-30T11"]);
    expect([...t.data.get().entries.values()].find((e) => e.title === "Call the bank")).toMatchObject({ remind_at: "2026-12-31T09:00:00+06:00", created_at: expect.stringContaining("2026-12-31T01:00") });
  });
  it("says when the allowance is used up, and doesn't keep trying", async () => {
    const t = setup([{ e: "error", code: "quota" }]);
    await t.assistant.send({ text: "one" });
    expect(t.messages()[0]).toMatchObject({ state: "queued", problem: "quota" });
    expect(t.data.get().entries.size).toBe(1);
  });
  it("tells one person's own limit from everyone's", async () => {
    const t = setup(new ApiError(429, "daily_limit"), new ApiError(429, "busy"));
    await t.assistant.send({ text: "one" });
    expect(t.messages()[0]).toMatchObject({ state: "queued", problem: "limit" });
    await t.assistant.resume();
    expect(t.messages()[0]).toMatchObject({ state: "queued", problem: "quota" });
  });
  it("an answer that breaks off changes nothing", async () => {
    const t = setup([{ e: "action", action: { do: "done", id: "deck" } }, { e: "error", code: "unavailable" }]);
    await t.assistant.send({ text: "deck done" });
    expect(t.data.get().entries.get("deck")?.status).toBe("open");
    expect(t.messages()[0]).toMatchObject({ state: "queued", problem: "unavailable" });
    expect(t.assistant.store.getState().draft).toBeUndefined();
  });
  it("a photo is uploaded once, even if the answer fails the first time", async () => {
    const t = setup(new ApiError(0, "network"));
    await t.assistant.send({ text: "x", photos: [{ uri: "a", thumb: "b", width: 1, height: 1 }] });
    await t.assistant.resume();
    expect(t.uploads).toEqual(["a"]);
  });
});

describe("other jobs", () => {
  it("returns actions and words without touching anything", async () => {
    const t = setup([{ e: "action", action: { do: "top", ids: ["deck"] } }, { e: "text", d: "One thing." }, done]);
    const seen: string[] = [];
    const r = await t.assistant.ask({ mode: "brief" }, (p) => seen.push(p.text));
    expect(r).toEqual({ actions: [{ do: "top", ids: ["deck"] }], text: "One thing." });
    expect(seen).toEqual(["", "One thing."]);
    expect(t.messages()).toEqual([]);
    expect(t.requests[0].mode).toBe("brief");
  });
  it("throws a typed problem when it can't", async () => {
    await expect(setup([{ e: "error", code: "quota" }]).assistant.ask({ mode: "plan" })).rejects.toMatchObject({ problem: "quota" });
    await expect(setup(new ApiError(0)).assistant.ask({ mode: "plan" })).rejects.toMatchObject({ problem: "offline" });
  });
});

describe("Keel's own times", () => {
  it("go along with every message, change by chat, and come back with undo", async () => {
    const t = setup([{ e: "action", action: { do: "settings", brief: "9" } }, { e: "text", d: "Enjoy the extra hour." }, done]);
    await t.assistant.send({ text: "brief me at 9" });
    expect(t.requests[0].context.rhythm).toEqual({ brief: "08:00", review: "21:00" });
    expect(t.data.get().settings.brief_time).toBe("09:00");
    t.assistant.undo(t.messages()[1].id);
    expect(t.data.get().settings.brief_time).toBe("08:00");
  });
});
it("looks back on what it couldn't set, instead of believing its own words", async () => {
  const t = setup([{ e: "action", action: { do: "edit", id: "deck", remind: "when she lands" } }, { e: "text", d: "Reminder set." }, done]);
  await t.assistant.send({ text: "remind me when she lands" });
  await t.assistant.send({ text: "did you set it?" });
  expect(t.requests[1].context.turns[1].text).toMatch(/NOT set for Deck.*when she lands/);
});
it("never leaves an empty answer, also when nothing needed changing", async () => {
  const t = setup([{ e: "action", action: { do: "settings", brief: "8:00" } }, done]);
  await t.assistant.send({ text: "brief me at 8" });
  expect(t.messages()[1].content).toMatch(/already/);
});
describe("conversations", () => {
  it("each has its own words, and all share one memory", async () => {
    const t = setup();
    await t.assistant.send({ text: "main talk" });
    const id = t.assistant.begin("plan the launch of the new website with Nadia and Karim next week");
    expect(t.data.get().entries.get(id)).toMatchObject({ kind: "thread", title: "Plan the launch of the new website with…" });
    await t.assistant.send({ text: "in here", threadId: id });
    await t.assistant.send({ text: "and more", threadId: id });
    expect(t.requests[1].context.turns).toEqual([]);
    expect(t.requests[2].context.turns.map((x) => x.text)).toEqual(["in here", "ok"]);
    expect(t.requests[2].context.items.map((i) => i.kind)).toEqual(["task"]);
    expect(t.messages().map((m) => m.thread)).toEqual([undefined, undefined, id, id, id, id]);
  });
  it("a deleted one leaves no words behind, but what was saved stays", async () => {
    const t = setup([{ e: "action", action: { do: "add", kind: "task", title: "Invoice" } }, { e: "text", d: "ok" }, done]);
    const id = t.assistant.begin("x");
    await t.assistant.send({ text: "secret", threadId: id });
    t.assistant.clear(id);
    expect(t.messages().every((m) => m.deleted_at && !m.content && !m.receipt)).toBe(true);
    expect([...t.data.get().entries.values()].find((e) => e.title === "Invoice")?.deleted_at).toBeUndefined();
    expect(t.data.get().entries.get(id)?.deleted_at).toBeTruthy();
    await t.assistant.send({ text: "again" });
    expect(t.requests[1].context.turns).toEqual([]);
  });
});
