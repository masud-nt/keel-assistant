import { expect, it } from "vitest";
import { buildContext, zoneFor, type Entry, type Link, type Mode } from "@pa/shared";
import { ChatBody } from "../../src/http/schemas";

const at = "2026-12-30T05:00:00.000Z";
const long = (n: number) => `"quoted" 😀 \n`.repeat(Math.ceil(n / 12)).slice(0, n);

it("whatever is stored, the server takes what the phone sends about it", () => {
  // A message that is refused would wait on the phone for ever.
  const entries: Entry[] = [];
  const links: Link[] = [];
  for (let i = 0; i < 1200; i++) {
    const kind = ["task", "event", "note", "project", "preference", "idea"][i % 6];
    entries.push({
      id: `e${i}`,
      kind: i === 5 ? "k".repeat(40) : kind,
      title: long(i % 7 ? 80 : 500),
      body: long(i % 5 ? 300 : 20_000),
      ...(kind === "task" || kind === "event" ? { status: i % 11 ? "open" : "done", due_at: `2026-12-${28 + (i % 4)}T10:00:00Z`, scheduled_for: `2027-01-${String((i % 28) + 1).padStart(2, "0")}` } : {}),
      // The first app let its model write anything here.
      attrs: { people: [long(300), 5, null, "Rafi", {}] as never, repeat: i % 2 ? long(200) : (7 as never) },
      created_at: at,
      updated_at: at,
    } as Entry);
    if (kind !== "project") links.push({ id: `l${i}`, from: `e${i}`, to: `e${3 + 6 * (i % 3)}`, relation: "part_of", updated_at: at });
  }
  const turns = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? ("user" as const) : ("assistant" as const), text: long(5000) }));
  for (const mode of ["chat", "brief", "plan", "steps", "catchup"] as Mode[])
    for (const focusId of [undefined, "e3", "e0"]) {
      const context = buildContext({ mode, text: long(400), entries, links, turns, zone: zoneFor("Asia/Dhaka"), now: new Date(at), focusId, recentIds: ["e1", "e2", "e4", "e5", "e8", "e10"] });
      const r = ChatBody.safeParse({ mode, text: "hi", context });
      expect(r.error?.issues.slice(0, 3), `${mode} ${focusId}`).toBeUndefined();
    }
});
