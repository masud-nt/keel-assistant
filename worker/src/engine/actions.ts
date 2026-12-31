import type { Action, Block, Priority } from "@pa/shared";

type Raw = Record<string, unknown>;

/** Other words models use for the same thing. */
const VERBS: Record<string, Action["do"]> = {
  add: "add", create: "add", new: "add", save: "add", remember: "add", store: "add",
  edit: "edit", update: "edit", change: "edit", move: "edit", reschedule: "edit", set: "edit",
  done: "done", complete: "done", completed: "done", finish: "done", finished: "done",
  drop: "drop", cancel: "drop", skip: "drop",
  delete: "delete", remove: "delete", forget: "delete",
  photo: "photo", image: "photo", settings: "settings", setting: "settings", configure: "settings", suggest: "suggest", step: "step", top: "top", show: "show",
};
const FIELD_NAMES: Record<string, string> = {
  scheduled_for: "day", date: "day", planned: "day",
  due_at: "due", deadline: "due", start: "due",
  remind_at: "remind", reminder: "remind",
  notes: "note", body: "note", details: "note", description: "note",
  person: "people", who: "people", name: "title",
  id: "ref", refs: "ref", reason: "why",
};
const PRIORITIES = new Set(["urgent", "high", "normal", "low"]);
/** Fields that null clears in an edit. */
const CLEARABLE = new Set(["project", "day", "due", "remind", "repeat"]);
const NOTHING = /^(null|none|n\/a|-)?$/i;

/** Checks one JSON object from the model and turns item numbers into ids. Returns no actions when it makes no sense. */
export function readAction(raw: unknown, refs: readonly string[]): Action[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const r: Raw = {};
  for (const [k, v] of Object.entries(raw)) {
    const name = FIELD_NAMES[k] ?? k;
    if (r[name] === undefined) r[name] = v;
  }
  const word = String(r.do ?? r.action ?? r.op ?? "").toLowerCase();
  // "set" without an item is about Keel itself.
  const own = word === "set" && r.ref === undefined && (r.brief !== undefined || r.review !== undefined);
  const verb = own ? "settings" : VERBS[word] ?? (word ? undefined : r.show ? "show" : r.kind && r.title ? "add" : undefined);
  if (!verb) return [];

  const ids = idsOf(r.ref, refs);
  switch (verb) {
    case "add": {
      const title = str(r.title);
      return title ? [{ do: "add", kind: str(r.kind) ?? "task", title, ...fields(r, false) } as Action] : [];
    }
    case "edit":
      return ids.map((id) => ({ do: "edit", id, ...(str(r.kind) ? { kind: str(r.kind) } : {}), ...(str(r.title) ? { title: str(r.title) } : {}), ...fields(r, true) }) as Action);
    case "done":
    case "drop":
    case "delete":
      return ids.map((id) => ({ do: verb, id }));
    case "photo": {
      const title = str(r.title) ?? str(r.caption);
      const n = Number(r.n ?? 1);
      return title ? [{ do: "photo", n: Number.isInteger(n) && n > 0 ? n : 1, title, ...opt("text", str(r.text)), ...opt("project", str(r.project)) }] : [];
    }
    case "suggest": {
      const day = str(r.day);
      if (!ids.length || (!day && r.drop !== true)) return [];
      return ids.map((id) => ({ do: "suggest", id, ...(r.drop === true ? { drop: true } : { day }), ...opt("why", str(r.why)) }));
    }
    case "step": {
      const title = str(r.title);
      return title ? [{ do: "step", title }] : [];
    }
    case "settings": {
      const [brief, review] = [str(r.brief), str(r.review)];
      return brief || review ? [{ do: "settings", ...opt("brief", brief), ...opt("review", review) }] : [];
    }
    case "top":
      return ids.length ? [{ do: "top", ids: ids.slice(0, 5) }] : [];
    case "show": {
      const block = readBlock(r, ids);
      return block ? [{ do: "show", block }] : [];
    }
  }
}

function fields(r: Raw, clearable: boolean): Raw {
  const out: Raw = {};
  for (const k of ["project", "day", "due", "remind", "repeat"]) {
    const v = r[k];
    if (clearable && CLEARABLE.has(k) && (v === null || (typeof v === "string" && NOTHING.test(v.trim())))) out[k] = null;
    else if (str(v) && !NOTHING.test(str(v)!)) out[k] = str(v);
  }
  const priority = str(r.priority)?.toLowerCase();
  if (priority && PRIORITIES.has(priority)) out.priority = priority as Priority;
  if (str(r.note)) out.note = str(r.note);
  const people = (Array.isArray(r.people) ? r.people : [r.people]).map(str).filter((x): x is string => !!x);
  if (people.length) out.people = people;
  // Models write "daily" or the time of the brief here now and then. All of it means yes.
  if (r.brief !== undefined) {
    const no = !r.brief || /^(?:false|no|off|never|none|null)$/i.test(String(r.brief).trim());
    if (!no) out.brief = true;
    else if (clearable) out.brief = false;
  }
  if (r.status === "waiting" || (clearable && r.status === "open")) out.status = r.status;
  return out;
}

function readBlock(r: Raw, ids: string[]): Block | undefined {
  const type = str(typeof r.show === "string" ? r.show : r.type)?.toLowerCase();
  const title = opt("title", str(r.title));
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const pairs = (v: unknown) =>
    list(v)
      .map((x): [string | undefined, unknown] => (Array.isArray(x) ? [str(x[0]), x[1]] : x && typeof x === "object" ? [str((x as Raw).label ?? (x as Raw).name), (x as Raw).value] : [undefined, undefined]))
      .filter((p): p is [string, unknown] => !!p[0]);
  switch (type) {
    case "list":
      return ids.length ? { type, ...title, ids: ids.slice(0, 30) } : undefined;
    case "choices": {
      const options = list(r.options).map(str).filter((x): x is string => !!x).slice(0, 5);
      return options.length ? { type, options } : undefined;
    }
    case "checklist": {
      const items = list(r.items).map(str).filter((x): x is string => !!x).slice(0, 20);
      return items.length ? { type, ...title, items } : undefined;
    }
    case "table": {
      const columns = list(r.columns).map((c) => str(c) ?? "").slice(0, 5);
      const rows = list(r.rows).filter(Array.isArray).slice(0, 30).map((row) => columns.map((_, i) => cell((row as unknown[])[i])));
      return columns.length && rows.length ? { type, ...title, columns, rows } : undefined;
    }
    case "stats": {
      const items = pairs(r.items).map(([label, v]) => ({ label, value: cell(v) })).slice(0, 6);
      return items.length ? { type, ...title, items } : undefined;
    }
    case "chart": {
      const bars = pairs(r.data ?? r.bars ?? r.items).map(([label, v]) => ({ label, value: Number(v) })).filter((b) => Number.isFinite(b.value)).slice(0, 12);
      return bars.length ? { type, ...title, ...opt("unit", str(r.unit)), bars } : undefined;
    }
    case "timeline": {
      const items = list(r.items)
        .map((x) => (Array.isArray(x) ? { when: str(x[0]), text: str(x[1]) } : { when: str((x as Raw | null)?.when), text: str((x as Raw | null)?.text) }))
        .filter((x): x is { when: string; text: string } => !!x.when && !!x.text)
        .slice(0, 20);
      return items.length ? { type, ...title, items } : undefined;
    }
    default:
      return undefined;
  }
}

/** "2", "[1] and [3]", "item 4". Not a title that happens to have a number in it. */
const NUMBERS = /^(?=.*\d)(?:\d|and|refs?|items?|[\s#[\](),.&])+$/i;

function idsOf(ref: unknown, refs: readonly string[]): string[] {
  const numbers = (Array.isArray(ref) ? ref : [ref]).flatMap((x) => (NUMBERS.test(String(x)) ? String(x).match(/\d+/g)! : []));
  const ids = numbers.map((n) => refs[Number(n) - 1]).filter((x): x is string => !!x);
  return [...new Set(ids)];
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
/** Table cells and figures may be numbers. */
const cell = (v: unknown): string => (typeof v === "number" ? String(v) : (str(v) ?? ""));

const opt = <K extends string, V>(k: K, v: V | undefined) => (v === undefined ? {} : { [k]: v }) as { [P in K]?: V };
