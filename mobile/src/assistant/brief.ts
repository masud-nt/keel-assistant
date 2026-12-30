import { createStore } from "zustand/vanilla";
import { priorityRank, timeOf, zoneFor, type Zone } from "@pa/shared";
import type { Core } from "../core/core";
import { todayOf, type Today } from "../data/derive";
import { clock } from "../data/format";

export type BriefState = {
  day?: string;
  text: string;
  /** What matters most, in order. */
  top: string[];
  /** "local": written by the phone because the assistant couldn't be reached. */
  state: "none" | "writing" | "ready" | "local";
};

/** The morning brief: written once a day, kept until the next one. */
export function createBrief({ data, assistant }: Pick<Core, "data" | "assistant">) {
  const kept = data.get().prefs.brief;
  const store = createStore<BriefState>(() => (kept ? { ...kept, state: "ready" } : { text: "", top: [], state: "none" }));
  let writing: Promise<void> | null = null;

  async function run(day: string): Promise<void> {
    store.setState({ day, text: "", top: [], state: "writing" });
    try {
      const { text, actions } = await assistant.ask({ mode: "brief" }, (p) => store.setState({ text: p.text }));
      const top = actions.flatMap((a) => (a.do === "top" ? a.ids : [])).slice(0, 3);
      if (!text.trim()) throw new Error("empty brief");
      store.setState({ text: text.trim(), top, state: "ready" });
      data.setPrefs({ brief: { day, text: text.trim(), top } });
    } catch {
      const zone = zoneFor(data.get().settings.tz);
      store.setState({ text: localBrief(todayOf(data.get().entries, day, zone), zone), top: [], state: "local" });
    }
  }

  return {
    store,
    /** Writes today's brief unless there is one. `again` writes a new one. */
    write(again = false): Promise<void> {
      const day = zoneFor(data.get().settings.tz).toLocal(data.now()).date;
      const s = store.getState();
      if (writing) return writing;
      if (!again && s.day === day && s.state === "ready") return Promise.resolve();
      return (writing = run(day).finally(() => {
        writing = null;
      }));
    },
  };
}
export type Brief = ReturnType<typeof createBrief>;

const things = (n: number) => `${n} ${n === 1 ? "thing" : "things"}`;

/** A brief made from the lists alone. */
export function localBrief(t: Today, zone: Zone): string {
  const [n, late] = [t.today.length, t.overdue.length];
  if (!n) return late ? `Nothing is planned today, but ${things(late)} from before ${late === 1 ? "is" : "are"} still open.` : "Nothing is planned today.";
  const out = [`${things(n)} today${late ? `, and ${late} from before` : ""}.`];
  const first = t.today.find((e) => timeOf(e, zone));
  if (first) out.push(`First is ${first.title} at ${clock(timeOf(first, zone)!)}.`);
  const top = [...t.today, ...t.overdue].filter((e) => e !== first && e.kind !== "event").sort((a, b) => priorityRank(a) - priorityRank(b))[0];
  if (top) out.push(priorityRank(top) < 2 ? `${top.title} matters most.` : `Then ${top.title}.`);
  const waiting = t.waiting.find((e) => Array.isArray(e.attrs?.people) && e.attrs.people.length);
  if (waiting) out.push(`You're waiting on ${(waiting.attrs!.people as string[])[0]} for ${waiting.title}.`);
  return out.join(" ");
}
