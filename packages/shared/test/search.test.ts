import { describe, it, expect } from "vitest";
import { isQuestion, search } from "../src/index";
import { entry } from "./helpers";

const all = [
  entry({ title: "Send investor deck", body: "Rafi wants the numbers page first" }),
  entry({ title: "Prepare investor meeting" }),
  entry({ kind: "decision", title: "Pricing stays at $19", body: "No discount for yearly plans" }),
  entry({ kind: "person", title: "Rafi Ahmed", body: "Runs shipping for partner D" }),
  entry({ kind: "idea", title: "Café loyalty cards", attrs: { people: ["Karim"] } }),
];
const titles = (q: string, mode?: "all" | "any") => search(all, q, { mode }).map((h) => h.entry.title);

describe("search box (every word must match)", () => {
  it("matches prefixes as you type", () => {
    expect(titles("inv de")).toEqual(["Send investor deck"]);
  });
  it("ranks a title match above a body match", () => {
    expect(titles("rafi")).toEqual(["Rafi Ahmed", "Send investor deck"]);
  });
  it("ignores accents and plurals", () => {
    expect(titles("cafe")).toEqual(["Café loyalty cards"]);
    expect(titles("meetings")).toEqual(["Prepare investor meeting"]);
  });
  it("finds people named on an item, and kinds by name", () => {
    expect(titles("karim")).toEqual(["Café loyalty cards"]);
    expect(titles("decision")).toEqual(["Pricing stays at $19"]);
  });
  it("forgives one wrong letter in a longer word", () => {
    expect(titles("investr deck")).toEqual(["Send investor deck"]);
    expect(titles("pricibg")).toEqual(["Pricing stays at $19"]);
  });
  it("returns nothing for blank or unmatched text", () => {
    expect(titles("   ")).toEqual([]);
    expect(titles("investor zebra")).toEqual([]);
  });
  it("skips deleted items", () => {
    expect(search([entry({ title: "gone", deleted_at: "2026-12-01T00:00:00Z" })], "gone")).toEqual([]);
  });
});

describe("matching a sentence (any meaningful word)", () => {
  it("finds what a question is about and ignores small talk", () => {
    expect(titles("what did we decide about the pricing?", "any")).toEqual(["Pricing stays at $19"]);
    expect(titles("can you please tell me what to do", "any")).toEqual([]);
  });
  it("puts the item matching more of the sentence first", () => {
    expect(titles("did I send the investor their deck", "any")[0]).toBe("Send investor deck");
  });
});

describe("isQuestion", () => {
  it("tells asking from telling", () => {
    for (const q of ["who runs shipping?", "What did we decide on pricing", "show me everything for B", "is the deck done? I need it", "remind me what Karim said"]) expect(isQuestion(q), q).toBe(true);
    for (const s of ["deck is done", "remind me to call Karim at 5", "I need to ask Rafi about it", "call with Karim went well"]) expect(isQuestion(s), s).toBe(false);
  });
});
