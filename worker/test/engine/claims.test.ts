import { describe, expect, it } from "vitest";
import { withoutClaims } from "../../src/engine/claims";

/** The words come in small pieces, as they do from a model. */
const said = (text: string, size = 4) => {
  const f = withoutClaims();
  let out = "";
  for (let i = 0; i < text.length; i += size) out += f.push(text.slice(i, i + size));
  return (out + f.end()).trim();
};

describe("withoutClaims", () => {
  it("leaves out what the card already says, or doesn't", () => {
    expect(said("I've set the daily reminders for both. The proposal is flagged for January 2nd.")).toBe("");
    expect(said("I've added that to Lumen. Do you want a deadline for it?")).toBe("Do you want a deadline for it?");
    expect(said("Done. I have now moved both to 8.30 a.m. on Friday.\nThat clears tomorrow.")).toBe("That clears tomorrow.");
    expect(said("I'll bring both up in your 08:00 brief every day! Start with the proposal.")).toBe("Start with the proposal.");
  });
  it("leaves out asking whether to do what is done", () => {
    expect(said("You prefer no meetings before 11. Should I schedule this anyway?")).toBe("You prefer no meetings before 11.");
    expect(said("Should I add it then?")).toBe("");
    for (const s of ["Should I add a reminder an hour before?", "Should I move it to Friday?"]) expect(said(s)).toBe(s);
  });
  it("keeps a clash or a consequence, also when it starts the same way", () => {
    for (const s of ["The board meeting is scheduled at the same time as your dentist, so one has to move.", "Your flight is scheduled for 6, so leave home by 4.", "It is set to rain tomorrow, take the umbrella."]) expect(said(s)).toBe(s);
    expect(said("The proposal is flagged for January 2nd. Both are now set.")).toBe("");
  });
  it("keeps everything else word for word", () => {
    for (const s of ["That leaves today with just the lease.", "I'd start with the proposal, it has a date. Then call Karim at 3.30 pm.", "Is it due on Friday?", "I've no date for it. When is it due?", "Rafi has set the date already.", "Yes.\n\n- one\n- two"]) for (const size of [1, 7, 500]) expect(said(s, size)).toBe(s);
  });
});
