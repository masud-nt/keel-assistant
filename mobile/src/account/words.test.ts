import { ApiError } from "../api/http";
import { explain, showInvite, wrongIn } from "./words";

describe("what is wrong with a form", () => {
  it("is said before asking the server", () => {
    expect(wrongIn({ name: " ", email: "mia", password: "short" })).toEqual({ name: "What should Keel call you?", email: "That doesn't look like an email address.", password: "Use at least 8 characters." });
    expect(wrongIn({ email: " mia@example.com ", password: "long enough" })).toEqual({});
    // Signing in only needs something to try.
    expect(wrongIn({ email: "mia@example.com", current: "" })).toEqual({ current: "Enter your password." });
  });
});

describe("what the server refused", () => {
  const words = (status: number, code?: string) => explain(new ApiError(status, code));
  it("points at the field it is about", () => {
    expect(words(422, "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL")).toEqual({ field: "email", text: "There's already an account with this email. Sign in instead." });
    expect(words(422, "email_taken")).toEqual({ field: "email", text: "Another account uses this email." });
    expect(words(401, "INVALID_EMAIL_OR_PASSWORD")).toEqual({ field: "current", text: "Wrong email or password." });
    expect(words(400, "INVALID_PASSWORD")).toEqual({ field: "current", text: "That isn't your password." });
    expect(words(400, "bad_code")).toEqual({ field: "code", text: "This code isn't right, or it has been used already." });
    expect(words(400, "INVALID_TOKEN")).toEqual({ field: "code", text: "This code isn't right, or it's older than a day." });
  });
  it("tells a lost connection from too many tries and from trouble", () => {
    expect(words(0, "network").text).toBe("Can't reach Keel. Check your connection and try again.");
    expect(words(429).text).toBe("Too many tries. Wait a few minutes and try again.");
    expect(words(429, "too_many").text).toBe("Too many tries. You can try again tomorrow.");
    expect(words(500).text).toBe("Something went wrong. Try again in a moment.");
    expect(explain(new TypeError("x")).text).toBe("Something went wrong. Try again in a moment.");
  });
});

it("shows a code the way it is written on the invite", () => {
  expect(["", "ab", "abcd", "abcde", "ABCD-EFGH", " abcd efgh ", "abcd-efgh-x"].map(showInvite)).toEqual(["", "AB", "ABCD", "ABCD-E", "ABCD-EFGH", "ABCD-EFGH", "ABCD-EFGH"]);
});
