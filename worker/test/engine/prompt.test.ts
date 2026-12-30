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
