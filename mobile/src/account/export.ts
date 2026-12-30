import { Directory, File, Paths } from "expo-file-system";
import { isActionable, isClosed, zoneFor, type Entry } from "@pa/shared";
import type { State } from "../data/data";
import { indexOf } from "../data/derive";
import { kindName } from "../data/format";
import type { LocalMessage } from "../data/storage";

const folder = () => new Directory(Paths.cache, "exports");
/** Another app may still be reading the last file, so it only goes when the next one is made or someone signs out. */
export function dropExports(): void {
  try {
    if (folder().exists) folder().delete();
  } catch (e) {
    console.warn("exports not deleted", e instanceof Error ? e.message : e);
  }
}
export function exportFile(name: string, text: string): File {
  dropExports();
  folder().create({ idempotent: true });
  const file = new File(folder(), name);
  file.create({ overwrite: true });
  file.write(text);
  return file;
}

const oldestFirst = (a: { created_at: string }, b: { created_at: string }) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0);
const spoken = (s: State): LocalMessage[] => [...s.messages.values()].sort(oldestFirst);
const live = (s: State): Entry[] => [...s.entries.values()].filter((e) => !e.deleted_at);

const rank = (e: Entry) => (isActionable(e) ? (isClosed(e) ? 2 : 0) : 1);
const day = (e: Entry) => e.due_at ?? e.scheduled_for ?? "9999";
/** What is open by date, then what is good to know, then what is done, latest first. */
const forReading = (a: Entry, b: Entry) => rank(a) - rank(b) || (rank(a) === 2 ? -1 : 1) * day(a).localeCompare(day(b)) || oldestFirst(a, b);

/** Everything, as a text document that can be read without Keel. */
export function asText(s: State, now: Date): string {
  const zone = zoneFor(s.settings.tz);
  const index = indexOf(s.entries, s.links);
  const when = (iso: string) => {
    const { date, time } = zone.toLocal(iso);
    return time === "23:59" ? date : `${date} ${time}`;
  };
  const line = (e: Entry): string => {
    const box = isActionable(e) && e.kind !== "event" ? (isClosed(e) ? "[x] " : "[ ] ") : "";
    const kind = e.kind === "task" ? "" : `${kindName(e.kind)}: `;
    const facts = [e.scheduled_for && `planned ${e.scheduled_for}`, e.due_at && `${e.kind === "event" ? "at" : "due"} ${when(e.due_at)}`, e.remind_at && `reminder ${when(e.remind_at)}`, e.priority && e.priority !== "normal" && e.priority].filter(Boolean).join(", ");
    const body = e.body ? `\n${e.body.split("\n").map((l) => `      ${l}`).join("\n")}` : "";
    return `- ${box}${kind}${e.title}${facts ? ` (${facts})` : ""}${body}`;
  };
  const list = (entries: Entry[]) => entries.filter((e) => e.kind !== "image").sort(forReading).map(line).join("\n");
  const loose = live(s).filter((e) => e.kind !== "project" && e.kind !== "image" && !index.projectOf(e.id));
  const parts = [
    `# Keel, ${zone.toLocal(now).date}`,
    ...index.projects.map((p) => [`## ${p.title}`, p.body, list(index.membersOf(p.id))].filter(Boolean).join("\n\n")),
    loose.length ? `## Without a project\n\n${list(loose)}` : "",
    s.messages.size ? `## Conversation\n\n${spoken(s).map((m) => `${m.role === "user" ? "You" : "Keel"}, ${when(m.created_at)}\n${m.content}`).join("\n\n")}` : "",
  ];
  return `${parts.filter(Boolean).join("\n\n")}\n`;
}

/** Everything, for a program to read. */
export function asJson(s: State, now: Date): string {
  const messages = spoken(s).map(({ state: _state, problem: _problem, photos: _photos, focusId: _focus, ...m }) => m);
  return JSON.stringify({ exported_at: now.toISOString(), settings: s.settings, entries: live(s), links: [...s.links.values()].filter((l) => !l.deleted_at), messages }, null, 2);
}
