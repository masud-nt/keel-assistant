import type { Entry } from "@pa/shared";
import type { Api } from "../api/client";
import { ApiError } from "../api/http";
import { createCore } from "../core/core";
import { memoryStorage } from "../data/storage";
import { readMessage, toolPage } from "./page";

const AT = "2026-12-30T05:00:00.000Z";
const theme = { ink: "#111", ink2: "#222", line: "#333", surface: "#fff", accent: "#00f" };
function setup(attrs: Entry["attrs"], answers: Array<string | Error>, trials: string[][]) {
  const storage = memoryStorage();
  storage.write({ entries: [{ id: "t", kind: "tool", title: "Split", attrs, created_at: AT, updated_at: AT }], settings: { tz: "Asia/Dhaka" } });
  const asked: object[] = [];
  let n = 0;
  const tool = async (req: object) => {
    asked.push(req);
    const a = answers.shift()!;
    if (a instanceof Error) throw a;
    return { html: a };
  };
  const core = createCore({ storage, api: () => ({ tool, sync: () => Promise.reject(new ApiError(0)) }) as unknown as Api, newId: () => `n${++n}`, read: async () => new ArrayBuffer(0), now: () => new Date(AT), trial: async () => trials.shift() ?? [] });
  return { core, asked, attrs: () => core.data.get().entries.get("t")!.attrs, state: () => core.tools.store.getState().t };
}

it("builds what was asked for, and keeps it", async () => {
  const t = setup({ asked: "5 people" }, ["<a>"], []);
  await t.core.tools.build("t");
  expect(t.attrs()).toEqual({ html: "<a>", ask: "5 people" });
  expect(t.state()).toEqual({});
});
it("has it repaired once when it fails its trial", async () => {
  const t = setup({ asked: "5 people" }, ["<bad>", "<good>"], [["n is not defined"], []]);
  await t.core.tools.build("t");
  expect(t.asked[1]).toEqual({ ask: "5 people", html: "<bad>", problems: ["n is not defined"] });
  expect(t.attrs()).toMatchObject({ html: "<good>" });
});
it("says so when it still doesn't work, and keeps the one that did", async () => {
  const t = setup({ html: "<old>", ask: "a", asked: "b", data: { n: 1 } }, ["<bad>", "<bad>"], [["x"], ["x"]]);
  await t.core.tools.build("t");
  expect(t.attrs()).toMatchObject({ html: "<old>", asked: "b" });
  expect(t.state().problem).toMatch(/didn't work/);
  t.core.tools.forget("t");
  expect(t.attrs()).toEqual({ html: "<old>", ask: "a", data: { n: 1 } });
});
it("a change keeps the data, and the one before can come back", async () => {
  const t = setup({ html: "<old>", ask: "a", asked: "b", data: { n: 1 } }, ["<new>"], []);
  await t.core.tools.build("t");
  expect(t.asked[0]).toEqual({ ask: "b", html: "<old>" });
  expect(t.attrs()).toEqual({ html: "<new>", before: "<old>", ask: "a. b", data: { n: 1 } });
  t.core.tools.back("t");
  expect(t.attrs()).toMatchObject({ html: "<old>", before: "<new>" });
});
it("waits for another try without a connection", async () => {
  const t = setup({ asked: "x" }, [new ApiError(0), "<a>"], []);
  await t.core.tools.build("t");
  expect(t.state().problem).toMatch(/connection/);
  await t.core.tools.build("t");
  expect(t.attrs()).toMatchObject({ html: "<a>" });
});

it("data can't break out of the script it stands in", () => {
  const page = toolPage("<p></p>", { a: "</script><img src=x>" }, theme);
  // One for the tool, one for the page around it.
  expect(page.split("</script>")).toHaveLength(3);
  expect(page).toMatch(/<iframe id="tool" sandbox="allow-scripts" srcdoc="/);
  expect(page).toMatch(/default-src 'none'/);
});
it("only understands what a tool may say", () => {
  expect(readMessage('{"t":"alarm","secs":60,"title":"Tea"}')).toEqual({ t: "alarm", secs: 60, title: "Tea" });
  for (const s of ["x", "null", "{}", '{"t":"open","url":"https://x"}', '{"t":"alarm","secs":-1}', '{"t":"ask","q":""}']) expect(readMessage(s)).toBeUndefined();
});
it("a second change is built as well, and a failed one isn't tried for ever", async () => {
  const t = setup({ asked: "a" }, ["<a>", "<b>", new ApiError(422)], []);
  expect(t.core.tools.due("t")).toBe(true);
  await t.core.tools.build("t");
  expect(t.core.tools.due("t")).toBe(false);
  t.core.edits.set("t", { attrs: { asked: "b" } });
  expect(t.core.tools.due("t")).toBe(true);
  await t.core.tools.build("t");
  t.core.edits.set("t", { attrs: { asked: "c" } });
  await t.core.tools.build("t");
  expect(t.state().problem).toBeTruthy();
  expect(t.core.tools.due("t")).toBe(false);
  t.core.edits.set("t", { attrs: { asked: "d" } });
  expect(t.core.tools.due("t")).toBe(true);
});
