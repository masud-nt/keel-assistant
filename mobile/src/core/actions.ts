import { useMemo } from "react";
import { dayOf, isClosed, zoneFor, type Entry } from "@pa/shared";
import { dayName } from "../data/format";
import type { Undo } from "../data/edits";
import { haptic } from "../ui/haptics";
import { showToast } from "../ui/overlay";
import { useCore } from "./context";

const low = (s: string) => (/^(Today|Tomorrow|Yesterday)/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** What the user can do to an item, with the feel, the confirmation and the way back that go with it. */
export function useActions() {
  const { data, edits } = useCore();
  return useMemo(() => {
    const zone = () => zoneFor(data.get().settings.tz);
    const today = () => zone().toLocal(data.now()).date;
    const say = (text: string, u: Undo) => {
      if (u.changes.length) showToast(text, { label: "Undo", run: u.undo });
    };
    const many = (n: number) => (n === 1 ? "" : ` ${n}`);
    return {
      toggle(e: Entry) {
        haptic("done");
        if (isClosed(e)) return edits.reopen(e.id);
        const u = edits.done([e.id]);
        const now = data.get().entries.get(e.id);
        const day = now && dayOf(now, zone());
        say(now && !isClosed(now) && day ? `Done. Back ${low(dayName(day, today()))}` : "Done", u);
      },
      move(ids: string[], day: string | null) {
        haptic();
        say(day ? `Moved${many(ids.length)} to ${low(dayName(day, today()))}` : "Date removed", edits.move(ids, day));
      },
      drop(ids: string[]) {
        haptic("warn");
        say(`Dropped${many(ids.length)}`, edits.drop(ids));
      },
      remove(ids: string[], what = "Deleted") {
        haptic("warn");
        say(what, edits.remove(ids));
      },
    };
  }, [data, edits]);
}
export type Actions = ReturnType<typeof useActions>;
