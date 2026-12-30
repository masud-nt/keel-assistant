import { describe, it, expect } from "vitest";
import { findByName, sameTitle } from "../src/index";

const items = ["Startup A", "Company B", "TechStudio", "Acme", "Acme Mobile App"].map((title) => ({ title }));
const found = (name: string) => findByName(name, items)?.title;

describe("findByName", () => {
  it("ignores filler words, so short names resolve", () => {
    expect(found("B")).toBe("Company B");
    expect(found("startup b")).toBe("Company B");
    expect(found("A")).toBe("Startup A");
  });
  it("sees through spacing and case", () => {
    expect(found("tech studio")).toBe("TechStudio");
    expect(found("TECHSTUDIO")).toBe("TechStudio");
  });
  it("prefers the exact name over a longer one that contains it", () => {
    expect(found("acme")).toBe("Acme");
    expect(found("acme mobile")).toBe("Acme Mobile App");
  });
  it("finds nothing for an unknown or empty name", () => {
    expect(found("Zenith")).toBeUndefined();
    expect(found("")).toBeUndefined();
    expect(found("???")).toBeUndefined();
  });
  it("when strict, a name that says more than a known one is something else", () => {
    const known = [{ title: "Shop C" }, { title: "Home renovation" }];
    expect(findByName("Coffee shop C", known, true)).toBeUndefined();
    expect(findByName("Coffee shop C", known)?.title).toBe("Shop C");
    expect(findByName("renovation", known, true)?.title).toBe("Home renovation");
    expect(findByName("C", known, true)?.title).toBe("Shop C");
  });
  it("does not match a single letter inside another word", () => {
    expect(findByName("C", [{ title: "Acme" }])).toBeUndefined();
  });
});

describe("sameTitle", () => {
  it("treats case, punctuation and small words as the same title", () => {
    expect(sameTitle("Send the deck to Rafi", "send deck to rafi.")).toBe(true);
    expect(sameTitle("Send the deck", "Send the invoice")).toBe(false);
    expect(sameTitle("Call Rafi", "Call")).toBe(false);
  });
});
