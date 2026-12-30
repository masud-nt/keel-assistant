import type { Entry, Link } from "@pa/shared";
import { createData } from "../data/data";
import { memoryStorage, type LocalMessage } from "../data/storage";
import { asJson, asText } from "./export";

const AT = "2026-12-30T05:00:00.000Z";
const e = (p: Partial<Entry> & { id: string; title: string }): Entry => ({ kind: "task", created_at: AT, updated_at: AT, ...p });
const link = (from: string, to: string): Link => ({ id: `${from}${to}`, from, to, relation: "part_of", updated_at: AT });
const said = (id: string, role: "user" | "assistant", content: string, at: string, more: object = {}): LocalMessage => ({ id, role, content, created_at: at, ...more });

function data() {
  const storage = memoryStorage();
  storage.write({
    settings: { tz: "Asia/Dhaka" },
    entries: [
      e({ id: "p", kind: "project", title: "Northwind", body: "Investor round" }),
      e({ id: "b0", title: "Book a room", status: "done", scheduled_for: "2026-12-20" }),
      e({ id: "b", title: "Send numbers", status: "done", scheduled_for: "2026-12-29" }),
      e({ id: "c", kind: "decision", title: "Raise in spring" }),
      e({ id: "f", title: "Pick a date", status: "open" }),
      e({ id: "a", title: "Prepare the deck", status: "open", due_at: "2027-01-02T09:00:00.000Z", priority: "urgent", body: "Two lines\nof notes" }),
      e({ id: "d", kind: "idea", title: "Stock report" }),
      e({ id: "x", title: "Gone", deleted_at: AT }),
      e({ id: "i", kind: "image", title: "Photo" }),
    ],
    links: [link("a", "p"), link("b", "p"), link("b0", "p"), link("c", "p"), link("f", "p"), link("x", "p")],
    messages: [said("m2", "assistant", "Saved.", "2026-12-30T05:00:05.000Z"), said("m1", "user", "deck by saturday", AT), said("m3", "user", "not sent yet", "2026-12-30T06:00:00.000Z", { state: "queued", photos: [{ uri: "file:///private", thumb: "", width: 1, height: 1 }] })],
  });
  return createData({ storage, sync: jest.fn(), now: () => new Date(AT), newId: () => "n", schedule: () => {} }).get();
}

it("writes a document someone can read, with what is open first and what is done last", () => {
  expect(asText(data(), new Date(AT))).toBe(`# Keel, 2026-12-30

## Northwind

Investor round

- [ ] Prepare the deck (due 2027-01-02 15:00, urgent)
      Two lines
      of notes
- [ ] Pick a date
- Decision: Raise in spring
- [x] Send numbers (planned 2026-12-29)
- [x] Book a room (planned 2026-12-20)

## Without a project

- Idea: Stock report

## Conversation

You, 2026-12-30 11:00
deck by saturday

Keel, 2026-12-30 11:00
Saved.

You, 2026-12-30 12:00
not sent yet
`);
});

it("writes everything as data, without what belongs to this phone", () => {
  const out = JSON.parse(asJson(data(), new Date(AT)));
  expect(Object.keys(out)).toEqual(["exported_at", "settings", "entries", "links", "messages"]);
  expect(out.entries.map((x: Entry) => x.id)).toEqual(["p", "b0", "b", "c", "f", "a", "d", "i"]);
  expect(out.messages.map((m: LocalMessage) => Object.keys(m).join())).toEqual(["id,role,content,created_at", "id,role,content,created_at", "id,role,content,created_at"]);
  expect(JSON.stringify(out)).not.toContain("file:///");
});
