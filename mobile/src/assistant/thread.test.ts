import { zoneFor } from "@pa/shared";
import type { LocalMessage } from "../data/storage";
import { suggestionsFor, threadOf } from "./thread";

const zone = zoneFor("Asia/Dhaka");
const m = (id: string, at: string, p: Partial<LocalMessage> = {}): LocalMessage => ({ id, role: "user", content: id, created_at: at, ...p });

it("reads from newest to oldest, with a line for every new day, and waiting messages last", () => {
  const messages = [
    m("b", "2026-12-29T10:00:00Z"),
    m("a", "2026-12-28T10:00:00Z"),
    m("w", "2026-12-29T09:00:00Z", { state: "queued" }),
    m("c", "2026-12-29T20:00:00Z"), // already the 30th in Dhaka
  ];
  expect(threadOf(messages, zone).map((r) => (r.type === "day" ? r.day : r.message.id))).toEqual(["w", "c", "2026-12-30", "b", "2026-12-29", "a", "2026-12-28"]);
  expect(threadOf([], zone)).toEqual([]);
});
it("suggests what makes sense now", () => {
  const none = { late: 0, today: 0, waiting: 0, total: 0 };
  expect(suggestionsFor({ ...none, minute: 600 })[0].text).toMatch(/call/i);
  const busy = suggestionsFor({ minute: 600, late: 3, today: 5, waiting: 2, total: 40 }).map((s) => s.label);
  expect(busy).toEqual(expect.arrayContaining(["What should I do first?", "Who am I waiting on?"]));
  expect(suggestionsFor({ minute: 1200, late: 0, today: 1, waiting: 0, total: 40 }).map((s) => s.label)).toContain("What did I finish today?");
});
