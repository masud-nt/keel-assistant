// Scores what the assistant stored for one fixture against its expectations.

export type Expectation = {
  /** One kind, or alternatives separated by "|" (e.g. "event|task"). */
  kind: string;
  /** Local day that may appear as due_at, remind_at (in fixture tz) or scheduled_for. */
  date_any?: string;
  title_any: string[];
  project?: string;
  due_date?: string;
  scheduled_for?: string;
  status?: string;
};

export type Fixture = {
  name: string;
  tz: string;
  now: string;
  messages: string[];
  expect: Expectation[];
};

export type StateEntry = {
  id: string;
  kind: string;
  title: string;
  body?: string;
  status?: string;
  due_at?: string;
  remind_at?: string;
  scheduled_for?: string;
  deleted_at?: string;
};
export type State = { entries: StateEntry[]; links: Array<{ from: string; to: string; relation: string; deleted_at?: string }> };

export type Score = { matched: number; total: number; duplicateProjects: number; extraEntries: number; score: number };

const SYNONYMS: Record<string, string> = { todo: "task", "to-do": "task", action: "task", meeting: "event", contact: "person" };
const canonKind = (k: string) => SYNONYMS[k.toLowerCase()] ?? k.toLowerCase();
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function localDate(iso: string, tz: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
}

export function scoreRun(fx: Fixture, state: State): Score {
  const entries = state.entries.filter((e) => !e.deleted_at);
  const links = state.links.filter((l) => !l.deleted_at);
  const byId = new Map(entries.map((e) => [e.id, e]));
  const projectOf = (id: string) =>
    links
      .filter((l) => l.from === id && l.relation === "part_of")
      .map((l) => byId.get(l.to))
      .find((p) => p && canonKind(p.kind) === "project");

  const used = new Set<string>();
  let matched = 0;
  for (const x of fx.expect) {
    const hit = entries.find((e) => {
      if (used.has(e.id) || !x.kind.split("|").map(canonKind).includes(canonKind(e.kind))) return false;
      const hay = `${e.title} ${e.body ?? ""}`.toLowerCase();
      if (!x.title_any.some((t) => hay.includes(t.toLowerCase()))) return false;
      if (x.project && !projectOf(e.id)?.title.toLowerCase().includes(x.project.toLowerCase())) return false;
      if (x.due_date && (!e.due_at || localDate(e.due_at, fx.tz) !== x.due_date)) return false;
      if (x.scheduled_for && e.scheduled_for !== x.scheduled_for) return false;
      if (x.date_any) {
        const days = [e.scheduled_for, e.due_at && localDate(e.due_at, fx.tz), e.remind_at && localDate(e.remind_at, fx.tz)];
        if (!days.includes(x.date_any)) return false;
      }
      if (x.status && e.status !== x.status) return false;
      return true;
    });
    if (hit) {
      used.add(hit.id);
      matched++;
    }
  }

  // Duplicate projects: titles where one normalized title contains another.
  const projects = entries.filter((e) => canonKind(e.kind) === "project").map((e) => norm(e.title));
  let duplicateProjects = 0;
  projects.forEach((t, i) => {
    if (projects.slice(0, i).some((o) => o === t || o.includes(t) || t.includes(o))) duplicateProjects++;
  });

  const nonProjEntries = entries.filter((e) => canonKind(e.kind) !== "project").length;
  const nonProjExpected = fx.expect.filter((x) => !x.kind.split("|").map(canonKind).includes("project")).length;
  const extraEntries = Math.max(0, nonProjEntries - nonProjExpected);

  const total = fx.expect.length;
  const raw = (total ? matched / total : 1) - 0.25 * duplicateProjects - 0.05 * Math.max(0, extraEntries - 2);
  return { matched, total, duplicateProjects, extraEntries, score: Math.max(0, Math.min(1, raw)) };
}
