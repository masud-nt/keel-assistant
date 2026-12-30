import { linksIn, parseRich } from "./text";

describe("parseRich", () => {
  it("splits paragraphs, bullets and numbered lines", () => {
    expect(parseRich("Two things.\n\n- First\n* Second\n1. Third")).toEqual([
      { type: "p", spans: [{ text: "Two things." }] },
      { type: "li", mark: "•", spans: [{ text: "First" }] },
      { type: "li", mark: "•", spans: [{ text: "Second" }] },
      { type: "li", mark: "1.", spans: [{ text: "Third" }] },
    ]);
  });
  it("keeps bold and drops other markup", () => {
    expect(parseRich("### Plan\nThe **deck** and `code` and *this*")).toEqual([
      { type: "p", spans: [{ text: "Plan", bold: true }] },
      { type: "p", spans: [{ text: "The " }, { text: "deck", bold: true }, { text: " and code and this" }] },
    ]);
  });
  it("leaves half-written bold alone while the text is still arriving", () => {
    expect(parseRich("The **de")).toEqual([{ type: "p", spans: [{ text: "The de" }] }]);
    expect(parseRich("2 * 3 * 4")).toEqual([{ type: "p", spans: [{ text: "2 * 3 * 4" }] }]);
  });
});

it("finds the links in a note, each one once", () => {
  expect(linksIn("Specs: https://example.com/a?b=1. And (http://foo.dev/x), again https://example.com/a?b=1")).toEqual(["https://example.com/a?b=1", "http://foo.dev/x"]);
  expect(linksIn("no links, just example.com and a@b.co")).toEqual([]);
});
