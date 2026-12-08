import { stripMarkdown } from "./text";

describe("stripMarkdown", () => {
  it("removes bold/italic/code markers and headings, keeps the words", () => {
    expect(stripMarkdown("Task added to project **Q**, due *Friday*.")).toBe("Task added to project Q, due Friday.");
    expect(stripMarkdown("## Saved\n- one\n- two `x`")).toBe("Saved\n• one\n• two x");
    expect(stripMarkdown("plain 2*3 stays")).toBe("plain 2*3 stays");
  });
});
