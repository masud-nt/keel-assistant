import { expect, it } from "vitest";
import { applySet, buildContext, zoneFor, type Mode } from "@pa/shared";
import { buildPrompt } from "../../src/engine/prompt";

const now = "2026-12-30T21:00:00+06:00";
const at = "2026-12-20T05:00:00.000Z";
const entries = [
  applySet(undefined, "copy", { kind: "task", title: "Update landing page copy", status: "open", scheduled_for: "2026-12-23" }, at),
  applySet(undefined, "bug", { kind: "task", title: "Fix checkout bug", status: "open", scheduled_for: "2026-12-29" }, at),
  applySet(undefined, "costs", { kind: "task", title: "Check server costs", status: "open", scheduled_for: "2026-12-30" }, at),
];
const memory = (mode: Mode) => {
  const context = buildContext({ mode, text: "", entries, links: [], turns: [], zone: zoneFor("Asia/Dhaka"), now: new Date(now) });
  return buildPrompt({ mode, text: "", context }, []).user;
};

it("says how late something is where Keel writes about it unasked, because models count days badly", () => {
  for (const mode of ["brief", "plan"] as const) {
    expect(memory(mode)).toMatch(/Update landing page copy · Wednesday 2026-12-23 \(7 days late\)/);
    expect(memory(mode)).toMatch(/Fix checkout bug · Tuesday 2026-12-29 \(1 day late\)/);
    expect(memory(mode)).toMatch(/Check server costs$/m);
  }
});

const chat = (extra: object = {}) => buildPrompt({ mode: "chat", text: "what can you do?", context: { ...buildContext({ mode: "chat", text: "", entries: [...entries, applySet(undefined, "pin", { kind: "task", title: "Pricing", status: "open", attrs: { brief: true } }, at)], links: [], turns: [], zone: zoneFor("Asia/Dhaka"), now: new Date(now), settings: { tz: "Asia/Dhaka", brief_time: "09:00", review_time: "" } }), ...extra } }, []);

it("knows when it comes by itself, and what it can do", () => {
  const { system, user } = chat();
  expect(user).toMatch(/^YOUR OWN TIMES morning brief 9:00|^YOUR OWN TIMES morning brief 09:00, evening review off$/m);
  expect(user).toMatch(/Pricing · in every brief/);
  expect(system).toMatch(/ABOUT YOU/);
  expect(chat({ rhythm: undefined }).user).not.toMatch(/YOUR OWN TIMES/);
});
it("uses examples nobody could mistake for their own work", () => {
  expect(chat().system).not.toMatch(/server/i);
});

it("brings in the parts a message needs, and leaves out the others", () => {
  const system = (text: string) => buildPrompt({ mode: "chat", text, context: { ...buildContext({ mode: "chat", text, entries, links: [], turns: [], zone: zoneFor("Asia/Dhaka"), now: new Date(now), settings: { tz: "Asia/Dhaka" } }) } }, []).system;
  const [track, tool] = [/KEEPING TRACK/, /\nTOOLS/];
  for (const t of ["I'm boiling eggs, 6 minutes", "count my days without coffee", "spent 200 on lunch", "drink 8 glasses a day", "I take Napa after dinner every day", "track my weight"]) expect(system(t), t).toMatch(track);
  for (const t of ["make me a bill splitter", "a quiz about capitals", "something where I can play with the numbers", "score board for tonight"]) expect(system(t), t).toMatch(tool);
  const plain = system("karim sends the contract by friday");
  expect(plain).not.toMatch(track);
  expect(plain).not.toMatch(tool);
});

it("asks nothing of the first release that it can't do", () => {
  const ask = (rhythm: boolean, text = "karim's phone is 0171, and boil eggs 6 minutes, can you do that?") => buildPrompt({ mode: "chat", text, context: buildContext({ mode: "chat", text, entries, links: [], turns: [], zone: zoneFor("Asia/Dhaka"), now: new Date(now), ...(rhythm ? { settings: { tz: "Asia/Dhaka" } } : {}) }) }, []).system;
  const old = ask(false);
  for (const word of [/"do":"tick"/, /"do":"settings"/, /^fields:/m, /^role:/m, /^brief:/m, /KEEPING TRACK/, /"brief":true/, /live timer, count/]) {
    expect(old).not.toMatch(word);
    expect(ask(true)).toMatch(word);
  }
  expect(old + ask(true)).not.toMatch(/§/);
  expect(old).toMatch(/They say: could I see Rafi/);
});
it("knows what is meant by the words people use when they talk", () => {
  const system = (text: string) => buildPrompt({ mode: "chat", text, context: buildContext({ mode: "chat", text, entries, links: [], turns: [], zone: zoneFor("Asia/Dhaka"), now: new Date(now), settings: { tz: "Asia/Dhaka" } }) }, []).system;
  for (const t of ["steeping tea, four minutes", "boil the eggs for ten minutes", "laundry is in, 2 hours", "start a 5-minute break", "I want a reading tracker", "I gave up smoking on monday"]) expect(system(t), t).toMatch(/KEEPING TRACK/);
  for (const t of ["make a stopwatch", "make a pomodoro clock"]) expect(system(t), t).toMatch(/\nTOOLS/);
});
