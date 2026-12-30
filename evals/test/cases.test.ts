import { describe, it, expect } from "vitest";
import type { StreamEvent } from "@pa/shared";
import { answer } from "../../worker/src/engine/run";
import { CASES, QUICK } from "../cases";
import { outcome, requestFor, type Case } from "../world";

/** Runs a written answer through the server's own parser, so the checks are tested without calling a model. */
async function respond(c: Case, written: string): Promise<StreamEvent[]> {
  const { request } = requestFor(c);
  const text = written.replace(/\{\{(.+?)\}\}/g, (_, title: string) => {
    const n = request.context.items.findIndex((i) => i.title === title) + 1;
    if (!n) throw new Error(`"${title}" is not in the context of "${c.name}"`);
    return String(n);
  });
  const events: StreamEvent[] = [];
  for await (const e of answer(request, { models: ["golden"], call: async function* () { yield { text }; } })) events.push(e);
  return events;
}
const failed = (checks: Record<string, boolean>) => Object.keys(checks).filter((k) => !checks[k]);

describe("the checks are fair", () => {
  for (const c of CASES) {
    it(`${c.name}: a perfect answer passes`, async () => expect(failed(c.check(outcome(c, await respond(c, c.golden))))).toEqual([]));
    it(`${c.name}: a useless answer fails`, async () => expect(failed(c.check(outcome(c, await respond(c, "Sure, I can help with that! 🎉"))))).not.toEqual([]));
  }
  it("the quick set exists", () => expect(QUICK.every((n) => CASES.some((c) => c.name === n))).toBe(true));
});
