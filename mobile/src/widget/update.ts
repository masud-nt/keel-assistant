import { zoneFor } from "@pa/shared";
import type { Core } from "../core/core";
import { indexOf } from "../data/derive";
import { light } from "../theme/colors";
import { soon } from "../util/soon";
import NextUp, { type NextUpProps } from "./NextUp";
import { widgetProps } from "./props";

const AFTER_EDIT = 900;
let last = "";

function update({ data }: Core): void {
  const s = data.get();
  const index = indexOf(s.entries, s.links);
  const colorOf = (id: string) => {
    const p = index.projectOf(id);
    return p ? light.hues[index.hueOf(p.id)] : light.faint;
  };
  write(widgetProps(s.entries, data.now(), zoneFor(s.settings.tz), colorOf));
}

function write(props: NextUpProps): void {
  const text = JSON.stringify(props);
  if (text === last) return;
  last = text;
  try {
    NextUp.updateSnapshot(props);
  } catch (e) {
    console.warn("widget not updated", e instanceof Error ? e.message : e);
  }
}

/** Keeps the home screen widget in step with someone's data, until it is stopped and emptied. */
export function startWidget(core: Core): { soon(): void; stop(): void } {
  const redraw = soon(() => update(core), AFTER_EDIT);
  redraw.call();
  const unwatch = core.data.store.subscribe((s, before) => {
    if (s.entries !== before.entries || s.links !== before.links) redraw.call();
  });
  return {
    soon: redraw.call,
    stop() {
      unwatch();
      redraw.stop();
      write({ looks: [], out: true });
    },
  };
}
