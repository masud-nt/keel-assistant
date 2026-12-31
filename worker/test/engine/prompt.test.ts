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
