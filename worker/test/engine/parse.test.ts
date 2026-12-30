import { describe, it, expect } from "vitest";
import { createOutputParser, type Piece } from "../../src/engine/parse";

/** Feeds text in pieces of `size` and joins neighbouring text pieces. */
function parse(output: string, size = 7): Piece[] {
  const p = createOutputParser();
  const out: Piece[] = [];
  const take = (pieces: Piece[]) => {
    for (const x of pieces) {
      const last = out[out.length - 1];
      if ("text" in x && last && "text" in last) last.text += x.text;
      else out.push({ ...x });
    }
  };
  for (let i = 0; i < output.length; i += size) take(p.push(output.slice(i, i + size)));
  take(p.end());
  return out;
}
const same = (output: string, expected: Piece[]) => {
  for (const size of [1, 3, 7, 1000]) expect(parse(output, size)).toEqual(expected);
};

describe("reading a model's output", () => {
  it("separates action lines from the reply", () => {
    same('{"do":"add","title":"a"}\n{"do":"done","ref":2}\nSaved both.', [{ json: { do: "add", title: "a" } }, { json: { do: "done", ref: 2 } }, { text: "Saved both." }]);
  });
  it("keeps paragraphs and lists in the reply", () => {
    same("First.\n\n- one\n- two", [{ text: "First.\n\n- one\n- two" }]);
  });
  it("understands objects spread over lines, side by side, in an array or in a code fence", () => {
    const [a, b] = [{ json: { do: "a" } }, { json: { do: "b", n: { x: "}" } } }];
    same('{\n  "do": "a"\n}\n{"do":"b","n":{"x":"}"}}\nok', [a, b, { text: "ok" }]);
    same('{"do":"a"} {"do":"b","n":{"x":"}"}}\nok', [a, b, { text: "ok" }]);
    same('[{"do":"a"},\n{"do":"b","n":{"x":"}"}}]\nok', [a, b, { text: "ok" }]);
    same('```json\n{"do":"a"}\n{"do":"b","n":{"x":"}"}}\n```\nok', [a, b, { text: "ok" }]);
    same('- {"do":"a"}\n1. {"do":"b","n":{"x":"}"}}\nok', [a, b, { text: "ok" }]);
  });
  it("finds actions written after the reply has started, and keeps the reply's lines apart", () => {
    same('Sure.\n{"do":"a"}\nDone.', [{ text: "Sure." }, { json: { do: "a" } }, { text: "\nDone." }]);
  });
  it("repairs small mistakes and drops lines it can't read, without losing the rest", () => {
    same('{"do":"a",}\nok', [{ json: { do: "a" } }, { text: "ok" }]);
    same("{'do':'a'}\nok", [{ json: { do: "a" } }, { text: "ok" }]);
    same('{"do" "a" !!}\nok', [{ text: "ok" }]);
  });
  it("closes an action that was cut off at the end", () => {
    same('{"do":"add","title":"Send the de', [{ json: { do: "add", title: "Send the de" } }]);
  });
  it("an action that is never closed doesn't swallow the next ones", () => {
    const [one, two] = [{ json: { do: "add", title: "One", people: ["Rafi"] } }, { json: { do: "add", title: "Two" } }];
    same('{"do":"add","title":"One","people":["Rafi"\n{"do":"add","title":"Two"}\nSaved both.', [one, two, { text: "Saved both." }]);
    same('{"do":"add","title":"One","people":["Rafi"]\n{"do":"add","title":"Two"}\nSaved both.', [one, two, { text: "Saved both." }]);
    // Objects inside an action may start on a line of their own.
    same('{"do":"show","show":"timeline","items":[\n{"when":"9:00","text":"a"},\n{"when":"10:00","text":"b"}\n]}\nok', [{ json: { do: "show", show: "timeline", items: [{ when: "9:00", text: "a" }, { when: "10:00", text: "b" }] } }, { text: "ok" }]);
  });
  it("drops what was half written when the answer reached its limit", () => {
    const p = createOutputParser();
    p.push('{"do":"add","title":"One"}\n{"do":"add","title":"Send the de');
    expect(p.end(true)).toEqual([]);
    expect(p.cut).toBe(true);
  });
  it("hides thinking", () => {
    same('<think>\nI should {"do":"x"}\n</think>\n\n{"do":"a"}\nok', [{ json: { do: "a" } }, { text: "ok" }]);
  });
  it("removes item numbers that leak into the reply", () => {
    same("Start with the deck [3], then [12].", [{ text: "Start with the deck, then." }]);
    same("[1] The deck is due.", [{ text: "The deck is due." }]);
  });
  it("keeps other brackets", () => {
    same("Use [draft] in the title", [{ text: "Use [draft] in the title" }]);
  });
  it("collects a page the model drew itself", () => {
    same("Here.\n```html\n<b>{x}</b>\n```\nBye", [{ text: "Here." }, { html: "<b>{x}</b>" }, { text: "\nBye" }]);
  });
  it("gives text out as it comes, not at the end", () => {
    const p = createOutputParser();
    expect(p.push("Hello the")).toEqual([{ text: "Hello the" }]);
    expect(p.push("re")).toEqual([{ text: "re" }]);
  });
});
