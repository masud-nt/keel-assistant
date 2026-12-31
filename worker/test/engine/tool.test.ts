import { describe, expect, it } from "vitest";
import type { CallModel } from "../../src/engine/run";
import { readTool, toolPrompt, writeTool } from "../../src/engine/tool";

const GOOD = "Here:\n```html\n<div id=\"n\"></div><script>1</script>\n```";
const says = (by: Record<string, string | Error>) => {
  const asked: string[] = [];
  const call: CallModel = async function* (model) {
    asked.push(model);
    const out = by[model];
    if (out instanceof Error) throw out;
    yield { text: out };
  };
  return { call, asked };
};

describe("tools", () => {
  it("takes the page out of the answer, and nothing that broke off", () => {
    expect(readTool(GOOD)).toBe('<div id="n"></div><script>1</script>');
    expect(readTool("```html\n<div></div><script>let a")).toBeUndefined();
    expect(readTool("```html\n<div>no script</div>\n```")).toBeUndefined();
    expect(readTool("I can't do that.")).toBeUndefined();
  });
  it("goes on to the next model when one fails or writes nothing useful", async () => {
    const a = says({ m1: new Error("busy"), m2: GOOD });
    expect((await writeTool({ ask: "x" }, ["m1", "m2"], a.call))?.model).toBe("m2");
    expect(await writeTool({ ask: "x" }, ["m1"], says({ m1: "no" }).call)).toBeUndefined();
    await expect(writeTool({ ask: "x" }, ["m1"], says({ m1: new Error("neurons") }).call)).rejects.toThrow("neurons");
  });
  it("asks another model to repair what didn't work, and says what went wrong", async () => {
    const a = says({ m1: GOOD, m2: GOOD });
    await writeTool({ ask: "split a bill", html: "<b>", problems: ["n is not defined"] }, ["m1", "m2"], a.call);
    expect(a.asked).toEqual(["m2"]);
    expect(toolPrompt({ ask: "split a bill", html: "<b>", problems: ["n is not defined"] }).user).toMatch(/<b>[\s\S]*- n is not defined[\s\S]*split a bill/);
  });
});
