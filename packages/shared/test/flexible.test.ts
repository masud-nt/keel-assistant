import { describe, it, expect } from "vitest";
import { applySet, buildContext, fieldsOf, fieldKind, resolveActions, undoOps, typesOf, type Action, type Entry, type Link, type Op } from "../src/index";
import { NOW, entry, partOf, zone } from "./helpers";

function world(entries: Entry[] = [], links: Link[] = []) {
  const e = new Map(entries.map((x) => [x.id, x]));
  const l = new Map(links.map((x) => [x.id, x]));
  let n = 0;
  const play = (ops: Op[]) => {
    for (const op of ops) {
      if (op.t === "entry") e.set(op.id, applySet(e.get(op.id), op.id, op.set, op.at));
      if (op.t === "link") l.set(op.id, { id: op.id, from: op.from, to: op.to, relation: op.relation, ...(op.deleted ? { deleted_at: op.at } : {}) });
    }
  };
  const w = {
    do(...actions: Action[]) {
      const r = resolveActions(actions, { entries: e.values(), links: l.values(), zone, now: NOW, newId: () => `n${++n}`, cause: "m", me: "Maya Rahman" });
      play(r.ops);
      return r;
    },
    undo: (r: ReturnType<typeof resolveActions>) => play(undoOps(r.changes, { entries: e.values(), links: l.values() }, NOW.toISOString())),
    live: () => [...e.values()].filter((x) => !x.deleted_at),
    by: (title: string) => [...e.values()].find((x) => x.title === title && !x.deleted_at)!,
    in: (title: string) => [...l.values()].filter((x) => !x.deleted_at && x.relation === "part_of" && x.from === w.by(title)?.id).map((x) => e.get(x.to)!.title).sort(),
    context: (text = "") => buildContext({ mode: "chat", text, entries: e.values(), links: l.values(), turns: [], zone, now: NOW }),
  };
  return w;
}

describe("fields of one's own", () => {
  it("are kept under their name, and merge one by one", () => {
    const w = world();
    w.do({ do: "add", kind: "person", title: "Karim", fields: { Phone: "01711 000000", "E-mail": "karim@example.com" } });
    w.do({ do: "edit", id: w.by("Karim").id, fields: { phone: "01811 000000", birthday: "4 march" } });
    expect(fieldsOf(w.by("Karim"))).toEqual([
      { key: "f_phone", label: "Phone", value: "01811 000000" },
      { key: "f_e_mail", label: "E mail", value: "karim@example.com" },
      { key: "f_birthday", label: "Birthday", value: "4 march" },
    ]);
    w.do({ do: "edit", id: w.by("Karim").id, fields: { "e-mail": null } });
    expect(fieldsOf(w.by("Karim")).map((f) => f.label)).toEqual(["Phone", "Birthday"]);
  });
  it("come back with undo", () => {
    const w = world([entry({ kind: "person", title: "Karim", attrs: { f_phone: "1" } })]);
    const r = w.do({ do: "edit", id: w.by("Karim").id, fields: { phone: "2", city: "Dhaka" } });
    w.undo(r);
    expect(w.by("Karim").attrs).toEqual({ f_phone: "1" });
  });
  it("know what can be done with them", () => {
    expect([fieldKind("Phone", "01711-000000"), fieldKind("Mobile", "+880 1711 000000"), fieldKind("Order no", "0171100000"), fieldKind("Mail", "a@b.co"), fieldKind("Site", "https://a.b/c"), fieldKind("Site", "example.com"), fieldKind("City", "Dhaka")]).toEqual(["phone", "phone", "text", "email", "link", "link", "text"]);
  });
  it("reach the assistant when they matter", () => {
    const w = world([entry({ kind: "person", title: "Karim", attrs: { f_phone: "017" } })]);
    expect(w.context("what is karim's phone number?").items[0]).toMatchObject({ title: "Karim", fields: { Phone: "017" } });
  });
});

describe("types of one's own", () => {
  it("are remembered with their fields, and offered next time", () => {
    const w = world();
    w.do({ do: "add", kind: "subscription", title: "Figma", fields: { price: 12, renews: "3 march" } });
    w.do({ do: "add", kind: "Subscription", title: "Notion", fields: { price: 8, seats: 2 } });
    expect(typesOf(w.live())).toEqual([{ name: "subscription", fields: ["Price", "Renews", "Seats"] }]);
    expect(w.context().types).toEqual([{ name: "subscription", fields: ["Price", "Renews", "Seats"] }]);
    expect(w.live().filter((e) => e.kind === "type")).toHaveLength(1);
  });
  it("aren't made for what Keel has already, unless it got fields", () => {
    const w = world();
    w.do({ do: "add", kind: "task", title: "a" }, { do: "add", kind: "person", title: "Karim", fields: { phone: "1" } });
    expect(typesOf(w.live())).toEqual([{ name: "person", fields: ["Phone"] }]);
  });
  it("aren't work, and don't get in the way", () => {
    const w = world();
    w.do({ do: "add", kind: "plant", title: "Monstera" });
    expect(w.context("monstera plant").items.map((i) => i.kind)).toEqual(["plant"]);
  });
});

describe("people and companies", () => {
  it("a person can be in several projects, with a role in each", () => {
    const w = world();
    w.do({ do: "add", kind: "person", title: "Nadia", project: "Lumen", role: "Designer" });
    const r = w.do({ do: "add", kind: "person", title: "Nadia", project: "Northwind", role: "Advisor" });
    expect(w.in("Nadia")).toEqual(["Lumen", "Northwind"]);
    expect(w.context("nadia").items[0].project).toBe("Lumen (Designer), Northwind (Advisor)");
    w.undo(r);
    expect(w.in("Nadia")).toEqual(["Lumen"]);
    expect(w.context("nadia").items[0].project).toBe("Lumen (Designer)");
  });
  it("me is one person, whatever it is called", () => {
    const you = entry({ kind: "person", title: "You" });
    const w = world([you]);
    w.do({ do: "add", kind: "person", title: "me", project: "Lumen", role: "CTO" }, { do: "add", kind: "person", title: "Maya", project: "Northwind" });
    expect(w.live().filter((e) => e.kind === "person")).toHaveLength(1);
    expect(w.by("Maya Rahman")).toMatchObject({ id: you.id, attrs: { me: true } });
    expect(w.in("Maya Rahman")).toEqual(["Lumen", "Northwind"]);
  });
  it("a project can belong to a company, but never to itself", () => {
    const w = world();
    w.do({ do: "add", kind: "project", title: "Atlas", project: "Northwind" });
    expect(w.in("Atlas")).toEqual(["Northwind"]);
    w.do({ do: "edit", id: w.by("Northwind").id, project: "Atlas" });
    expect(w.in("Northwind")).toEqual([]);
    expect(w.context().projects).toContain("Atlas (part of Northwind)");
    w.do({ do: "edit", id: w.by("Atlas").id, project: "Lumen" });
    expect(w.in("Atlas")).toEqual(["Lumen"]);
  });
  it("what else is added on a company's page still gets one home", () => {
    const [a, b] = [entry({ kind: "project", title: "A" }), entry({ kind: "project", title: "B" })];
    const t = entry({ title: "x" });
    const w = world([a, b, t], [partOf(t, a)]);
    w.do({ do: "edit", id: t.id, project: "B" });
    expect(w.in("x")).toEqual(["B"]);
  });
});

it("a deadline can be fixed or flexible, and work can have no end", () => {
  const w = world();
  w.do({ do: "add", kind: "task", title: "Tax return", due: "4 jan", deadline: "fixed" }, { do: "add", kind: "task", title: "Integration", ongoing: true });
  expect(w.by("Tax return").attrs).toEqual({ deadline: "fixed" });
  expect(w.by("Integration").attrs).toEqual({ ongoing: true });
  const items = w.context().items;
  expect([items.find((i) => i.title === "Tax return")?.deadline, items.find((i) => i.title === "Integration")?.ongoing]).toEqual(["fixed", true]);
});
