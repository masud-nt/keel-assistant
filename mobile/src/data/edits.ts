import { applySet, createResolver, cut, isClosed, sameName, undoOps, valuesBefore, zoneFor, type Action, type Change, type Entry, type EntrySet, type Op, type Priority } from "@pa/shared";
import { worldOf, type Data } from "./data";

export type Undo = { changes: Change[]; undo(): void };
export type NewItem = { kind: string; title: string; day?: string; due?: string; remind?: string; priority?: Priority; note?: string; project?: string };

/** Changes made by hand. They follow the same rules as the assistant's, and each one can be taken back. */
export function createEdits(data: Data) {
  const at = () => data.now().toISOString();
  const entry = (id: string) => data.get().entries.get(id);

  const undoable = (changes: Change[]): Undo => ({ changes, undo: () => data.apply(undoOps(changes, worldOf(data.get()), at())) });

  function act(actions: Action[]): Undo {
    const s = data.get();
    const r = createResolver({ ...worldOf(s), zone: zoneFor(s.settings.tz), now: data.now(), newId: data.newId, cause: "phone" });
    for (const a of actions) r.apply(a);
    const { ops, changes } = r.finish();
    data.apply(ops);
    return undoable(changes);
  }

  const partOf = (id: string) => [...data.get().links.values()].filter((l) => l.from === id && l.relation === "part_of" && !l.deleted_at);

  function assign(id: string, project: string | null): Undo {
    const time = at();
    const old = partOf(id).filter((l) => l.to !== project);
    const ops: Op[] = old.map((l) => ({ t: "link", id: l.id, from: l.from, to: l.to, relation: l.relation, at: time, deleted: true }));
    const links: NonNullable<Change["links"]> = old.map(({ id: lid, from, to, relation }) => ({ id: lid, from, to, relation, was: "removed" }));
    if (project && !partOf(id).some((l) => l.to === project)) {
      const l = { id: data.newId(), from: id, to: project, relation: "part_of" };
      ops.push({ t: "link", ...l, at: time });
      links.push({ ...l, was: "added" });
    }
    data.apply(ops);
    return undoable(ops.length ? [{ op: "updated", entry_id: id, links }] : []);
  }

  return {
    done: (ids: string[]): Undo => act(ids.map((id) => ({ do: "done", id }))),
    drop: (ids: string[]): Undo => act(ids.map((id) => ({ do: "drop", id }))),
    remove: (ids: string[]): Undo => act(ids.map((id) => ({ do: "delete", id }))),
    /** To another day, or to no day at all. */
    move: (ids: string[], day: string | null): Undo => act(ids.map((id) => ({ do: "edit", id, day, ...(day ? {} : { due: null, remind: null }) }))),
    act,

    reopen(id: string): void {
      if (entry(id)) data.apply([{ t: "entry", id, set: { status: "open", attrs: { done_at: null } }, at: at() }]);
    },

    /** Writes the given fields as they are. */
    set(id: string, wanted: EntrySet): Undo {
      const e = entry(id);
      if (!e) return undoable([]);
      const set = Object.fromEntries(
        Object.entries(wanted).filter(([k, v]) => {
          if (k === "attrs") return true;
          const now = k === "deleted" ? !!e.deleted_at : e[k as keyof Entry];
          return (v || null) !== (now || null);
        }),
      ) as EntrySet;
      if (!Object.keys(set).length) return undoable([]);
      const change: Change = { op: "updated", entry_id: id, kind: e.kind, title: e.title, before: valuesBefore(e, set), after: set };
      data.apply([{ t: "entry", id, set, at: at() }]);
      return undoable([change]);
    },

    /** Returns the new item's id, or undefined without a title. */
    add(n: NewItem): string | undefined {
      const title = cut(n.title.trim(), 500);
      if (!title) return undefined;
      const id = data.newId();
      const time = at();
      const set: EntrySet = {
        kind: n.kind,
        title,
        ...(n.kind === "task" ? { status: "open" } : {}),
        ...(n.day ? { scheduled_for: n.day } : {}),
        ...(n.due ? { due_at: n.due } : {}),
        ...(n.remind ? { remind_at: n.remind } : {}),
        ...(n.priority ? { priority: n.priority } : {}),
        ...(n.note?.trim() ? { body: n.note.trim() } : {}),
      };
      data.apply([{ t: "entry", id, set, at: time }, ...(n.project ? [{ t: "link", id: data.newId(), from: id, to: n.project, relation: "part_of", at: time } as Op] : [])]);
      return id;
    },

    /** Puts a person in one more project. */
    seat(id: string, project: string): void {
      if (!partOf(id).some((l) => l.to === project)) data.apply([{ t: "link", id: data.newId(), from: id, to: project, relation: "part_of", at: at() }]);
    },
    unseat(id: string, project: string): void {
      const time = at();
      data.apply(partOf(id).filter((l) => l.to === project).map((l): Op => ({ t: "link", id: l.id, from: l.from, to: l.to, relation: l.relation, at: time, deleted: true })));
    },

    /** Puts an item in one project, or in none. */
    assign,

    /** The project with exactly this name, made if there is none. Whoever types a name out means that one. */
    project(name: string): string {
      const known = [...data.get().entries.values()].find((e) => e.kind === "project" && !e.deleted_at && !isClosed(e) && sameName(e.title, name));
      if (known) return known.id;
      const id = data.newId();
      data.apply([{ t: "entry", id, set: { kind: "project", title: cut(name.trim(), 120) }, at: at() }]);
      return id;
    },
  };
}
export type Edits = ReturnType<typeof createEdits>;

/** What an item would look like with a change applied. */
export const preview = (e: Entry, set: EntrySet): Entry => applySet(e, e.id, set, e.updated_at);
