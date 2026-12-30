import { zoneFor, type Entry, type Link } from "../src/index";

export const zone = zoneFor("Asia/Dhaka");
/** Wednesday 30 December 2026, 11:00 in Dhaka. */
export const NOW = new Date("2026-12-30T05:00:00Z");
export const TODAY = "2026-12-30";

let n = 0;
export const entry = (p: Partial<Entry>): Entry => ({
  id: `e${++n}`,
  kind: "task",
  title: "t",
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
  ...(p.kind === undefined || p.kind === "task" ? { status: "open" as const } : {}),
  ...p,
});
export const partOf = (from: Entry, to: Entry): Link => ({ id: `l${++n}`, from: from.id, to: to.id, relation: "part_of" });
