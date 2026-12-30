import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { createDb } from "../../src/db/client";
import { SCHEMA } from "../../src/db/schema";
import { createStore } from "../../src/db/store";
import { emptyDb } from "../helpers/surreal";

it("turns a version 1 database with notes in it into a version 2 one", async () => {
  const db = createDb(await emptyDb());
  await db.query(readFileSync(new URL("./version-1.surql", import.meta.url), "utf8"));
  await db.query(`
    CREATE entry:task SET owner = "me", kind = "task", title = "Call Rafi", status = "open", scheduled_for = "2026-12-08", attrs = { people: ["Rafi"] };
    CREATE entry:shop SET owner = "me", kind = "project", title = "Shop";
    RELATE entry:task->link:part->entry:shop SET owner = "me", relation = "part_of";
    CREATE message:ask SET owner = "me", role = "user", content = "Remind me to call Rafi";
    CREATE message:reply SET owner = "me", role = "assistant", content = "Done", receipt = { changes: [] };
    CREATE settings:me SET owner = "me", tz = "Asia/Dhaka", brief_time = "08:30";`);

  await db.query(SCHEMA);
  const store = createStore(db);
  const got = await store.sync("me", [], null, 100);
  expect(got.entries.map((e) => [e.id, e.title, e.status, e.scheduled_for, e.attrs]).sort()).toEqual([
    ["shop", "Shop", undefined, undefined, {}],
    ["task", "Call Rafi", "open", "2026-12-08", { people: ["Rafi"] }],
  ]);
  expect(got.links).toMatchObject([{ id: "part", from: "task", to: "shop", relation: "part_of" }]);
  expect(got.messages.map((m) => m.content).sort()).toEqual(["Done", "Remind me to call Rafi"]);
  for (const m of got.messages) expect(m.updated_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  expect(got.settings).toEqual({ tz: "Asia/Dhaka", brief_time: "08:30" });

  // Applying it again changes nothing.
  await db.query(SCHEMA);
  expect(await store.sync("me", [], null, 100)).toEqual(got);
});
