import { describe, it, expect } from "vitest";
import type { AssistantContext, ChatRequest, StreamEvent } from "@pa/shared";
import { answer, type CallModel, type ModelEvent } from "../../src/engine/run";

const context: AssistantContext = {
  now: "2026-12-30T18:05:00+06:00",
  tz: "Asia/Dhaka",
  items: [
    { id: "aaa", group: "today", kind: "task", title: "Send deck", project: "Startup A", when: "2026-12-30 17:00", priority: "urgent" },
    { id: "bbb", group: "overdue", kind: "task", title: "Check server", when: "2026-12-28", note: "Port 22", recent: true },
  ],
  projects: ["Startup A"],
  about: ["Keep replies short"],
  turns: [{ role: "user", text: "hello" }],
};
const ask = (p: Partial<ChatRequest> = {}): ChatRequest => ({ mode: "chat", text: "deck is done", context, ...p });

/** A model that says each string in turn, or throws. */
const says = (...outputs: Array<string | Error>): { call: CallModel; prompts: Array<{ model: string; system: string; user: string; images: string[] }> } => {
  const prompts: Array<{ model: string; system: string; user: string; images: string[] }> = [];
  const call: CallModel = async function* (model, prompt) {
    prompts.push({ model, ...prompt });
    const out = outputs[prompts.length - 1];
    if (out instanceof Error) throw out;
    for (const c of out ?? "") yield { text: c } as ModelEvent;
    yield { usage: { in: 100, out: 10 } };
  };
  return { call, prompts };
};
const collect = async (req: ChatRequest, call: CallModel, more: object = {}) => {
  const events: StreamEvent[] = [];
  for await (const e of answer(req, { models: ["m1", "m2"], call, ...more })) events.push(e);
  return {
    events,
    actions: events.flatMap((e) => (e.e === "action" ? [e.action] : [])),
    text: events.map((e) => (e.e === "text" ? e.d : "")).join(""),
    last: events[events.length - 1],
  };
};

describe("answer", () => {
  it("says nothing about its own work once it has done some, but answers questions about it", async () => {
    const r = await collect(ask(), says('{"do":"edit","ref":2,"remind":"9:00"}\nI\'ve set a reminder. The deck comes first.').call);
    expect(r.text.trim()).toBe("The deck comes first.");
    expect((await collect(ask(), says("Your reminder is set for 9. Anything else?").call)).text).toBe("Your reminder is set for 9. Anything else?");
  });
  it("streams actions with real ids, then the reply", async () => {
    const r = await collect(ask(), says('{"do":"done","ref":1}\nNice. The server is next.').call);
    expect(r.actions).toEqual([{ do: "done", id: "aaa" }]);
    expect(r.text).toBe("Nice. The server is next.");
    expect(r.last).toMatchObject({ e: "done", model: "m1", tokens: { in: 100, out: 10 } });
  });
  it("shows the model the calendar, the memory with numbers, and the message", async () => {
    const m = says("ok");
    await collect(ask(), m.call);
    const { user } = m.prompts[0];
    expect(user).toContain("Wednesday 2026-12-30, 18:05");
    expect(user).toContain("Thursday 2026-12-31");
    expect(user).toContain("[1] task: Send deck · Startup A · 17:00 · urgent");
    expect(user).toContain("[2] task: Check server · Monday 2026-12-28 · just mentioned · note: Port 22");
    expect(user).toContain("Keep replies short");
    expect(user.trimEnd().endsWith("deck is done")).toBe(true);
  });
  it("tries the next model when the first fails before saying anything", async () => {
    const m = says(new Error("3040: Capacity temporarily exceeded"), "Hi.");
    const r = await collect(ask(), m.call);
    expect(m.prompts.map((p) => p.model)).toEqual(["m1", "m2"]);
    expect(r.text).toBe("Hi.");
    expect(r.last).toMatchObject({ e: "done", model: "m2" });
  });
  it("tries the next model when the first says nothing useful", async () => {
    const r = await collect(ask(), says("  \n", "Here.").call);
    expect(r.text).toBe("Here.");
  });
  it("never ends with silence", async () => {
    const r = await collect(ask(), says("", "").call);
    expect(r.text.length).toBeGreaterThan(10);
    expect(r.last.e).toBe("done");
  });
  it("actions without words are fine: the app writes the sentence", async () => {
    const r = await collect(ask(), says('{"do":"done","ref":1}').call);
    expect(r.actions).toHaveLength(1);
    expect(r.text).toBe("");
    expect(r.last).toMatchObject({ e: "done", model: "m1" });
  });
  it("says when the free allowance is used up", async () => {
    const quota = new Error("4006: you have used up your daily free allocation of 10,000 neurons");
    expect((await collect(ask(), says(quota, quota).call)).events).toEqual([{ e: "error", code: "quota" }]);
  });
  it("says to try later when every model is down", async () => {
    expect((await collect(ask(), says(new Error("boom"), new Error("boom")).call)).last).toEqual({ e: "error", code: "unavailable" });
  });
  it("reports a break in the middle, so the app doesn't save half an answer", async () => {
    const call: CallModel = async function* () {
      yield { text: '{"do":"done","ref":1}\nNi' };
      throw new Error("socket closed");
    };
    const r = await collect(ask(), call);
    expect(r.actions).toHaveLength(1);
    expect(r.last).toEqual({ e: "error", code: "unavailable" });
  });
  it("says so when there was too much for one answer, and saves nothing by halves", async () => {
    const long: CallModel = async function* (_m, _p, { maxTokens }) {
      yield { text: '{"do":"add","kind":"task","title":"One"}\n{"do":"add","kind":"task","title":"Tw' };
      yield { usage: { in: 100, out: maxTokens } };
    };
    const r = await collect(ask(), long);
    expect(r.actions).toEqual([{ do: "add", kind: "task", title: "One" }]);
    expect(r.text).toBe("That was more than fits in one answer, so I stopped after what you see here. Tell me the rest again.");
    expect(r.last).toMatchObject({ e: "done" });
  });
  it("marks a reply that was cut short", async () => {
    const long: CallModel = async function* (_m, _p, { maxTokens }) {
      yield { text: "It is a long story, and it" };
      yield { usage: { in: 100, out: maxTokens } };
    };
    expect((await collect(ask(), long)).text).toBe("It is a long story, and it…");
  });
  it("only allows what fits the job", async () => {
    const plan = await collect(ask({ mode: "plan", text: "" }), says('{"do":"suggest","ref":2,"day":"2026-12-31"}\n{"do":"done","ref":1}\nOk.').call);
    expect(plan.actions).toEqual([{ do: "suggest", id: "bbb", day: "2026-12-31" }]);
    const chat = await collect(ask(), says('{"do":"suggest","ref":2,"day":"2026-12-31"}\nOk.').call);
    expect(chat.actions).toEqual([]);
  });
  it("adds memories found by meaning, numbered after the rest", async () => {
    const m = says('{"show":"list","refs":[3]}\nThis one.');
    const r = await collect(ask({ text: "who runs shipping?" }), m.call, { extra: [{ id: "ccc", group: "related", kind: "person", title: "Rafi" }, { id: "aaa", group: "related", kind: "task", title: "Send deck" }] });
    expect(m.prompts[0].user).toContain("[3] person: Rafi");
    expect(m.prompts[0].user).not.toContain("[4]");
    expect(r.actions).toEqual([{ do: "show", block: { type: "list", ids: ["ccc"] } }]);
  });
  it("turns a page the model drew into a block", async () => {
    const r = await collect(ask(), says("Here.\n```html\n<b>x</b>\n```").call);
    expect(r.actions).toEqual([{ do: "show", block: { type: "html", html: "<b>x</b>" } }]);
  });
  it("sends photos along and asks for a description", async () => {
    const m = says("ok");
    await collect(ask({ photos: [{ key: "me/1.jpg", mime: "image/jpeg" }] }), m.call, { images: ["data:image/jpeg;base64,AA"] });
    expect(m.prompts[0].images).toEqual(["data:image/jpeg;base64,AA"]);
    expect(m.prompts[0].system).toContain('"do":"photo"');
  });
});

describe("breaking an item down", () => {
  it("accepts steps in any of the shapes models write them", async () => {
    const { call } = says('{"step":"Pull the numbers"}\n{"do":"step","title":"Outline"}\n{"do":"draft","title":"Draft the ask"}\nStart with the numbers.');
    const r = await collect(ask({ mode: "steps", text: "" }), call);
    expect(r.actions).toEqual([{ do: "step", title: "Pull the numbers" }, { do: "step", title: "Outline" }, { do: "step", title: "Draft the ask" }]);
    expect(r.text).toBe("Start with the numbers.");
  });
});
