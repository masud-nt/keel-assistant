import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { WebView, type WebViewProps } from "react-native-webview";
import { create, useStore } from "zustand";
import { stable, type Entry } from "@pa/shared";
import { useCore } from "../core/context";
import { radius, useColors } from "../theme/theme";
import { Working } from "../ui/bits";
import { Button } from "../ui/Button";
import { openAssistant } from "../ui/Dock";
import { haptic } from "../ui/haptics";
import { Icon } from "../ui/Icon";
import { Press } from "../ui/Press";
import { T } from "../ui/Text";
import { steadily, type Soon } from "../util/soon";
import { answerScript, readMessage, toolPage, type ToolAlarm, type ToolMessage } from "./page";
import { askedOf, htmlOf, type ToolStage, type Trial } from "./tools";

/** Nothing leaves the page, and nothing on the phone can be read from it. */
const CLOSED = {
  originWhitelist: ["*"],
  // An address that isn't on the list above would open in the browser. So all are, and then none is let through.
  onShouldStartLoadWithRequest: (r: { url: string }) => r.url === "about:blank",
  setSupportMultipleWindows: false,
  javaScriptCanOpenWindowsAutomatically: false,
  allowFileAccess: false,
  allowFileAccessFromFileURLs: false,
  allowUniversalAccessFromFileURLs: false,
  domStorageEnabled: false,
  geolocationEnabled: false,
  incognito: true,
  cacheEnabled: false,
  mixedContentMode: "never",
} satisfies WebViewProps;
const MAX_HEIGHT = 900;
const SAVE_MS = 1000;
/** A tool can't use up the day's allowance by itself. */
const QUESTIONS = 20;

const useToolTheme = () => {
  const c = useColors();
  return { ink: c.ink, ink2: c.ink2, line: c.line, surface: c.surface, accent: c.hues[0] };
};

/** A tool at work. */
function Box({ e, html }: { e: Entry; html: string }) {
  const { data, edits, api } = useCore();
  const theme = useToolTheme();
  const web = useRef<ComponentRef<typeof WebView>>(null);
  const [height, setHeight] = useState(180);
  const asked = useRef(0);
  /** What this view has written, to tell it from what another one or another phone did. */
  const own = useRef(stable(e.attrs?.data));
  const latest = useRef<unknown>(undefined);
  const id = e.id;
  const alarm = useRef<ToolAlarm | null>(undefined);
  const save = useCallback(() => {
    const now = data.get().entries.get(id);
    const [kept, ring] = [latest.current, alarm.current];
    // Handed over once. Kept any longer, closing this view would put old data over what came since.
    latest.current = alarm.current = undefined;
    const text = stable(kept);
    const attrs: Record<string, unknown> = {};
    if (kept !== undefined && text !== stable(now?.attrs?.data)) {
      own.current = text;
      attrs.data = kept;
    }
    // A tool that sets its alarm again every second still means the same one.
    const set = now?.attrs?.alarm as ToolAlarm | null | undefined;
    if (ring === null ? set : ring && !(set && set.title === ring.title && Math.abs(Date.parse(set.at) - Date.parse(ring.at)) < 2000)) attrs.alarm = ring;
    if (Object.keys(attrs).length) edits.set(id, { attrs });
  }, [data, edits, id]);
  const saving = useRef<Soon>(undefined);
  useEffect(() => {
    const later = (saving.current = steadily(save, SAVE_MS));
    return () => {
      later.stop();
      save();
    };
  }, [save]);
  const kept = stable(e.attrs?.data);
  const [shown, setShown] = useState(kept);
  useEffect(() => {
    if (kept === own.current) return;
    own.current = kept;
    latest.current = undefined;
    setShown(kept);
  }, [kept]);
  // Its data goes in once. After that the page has it.
  const page = useMemo(() => toolPage(html, JSON.parse(shown), theme), [html, shown, theme.ink, theme.surface]); // eslint-disable-line react-hooks/exhaustive-deps

  const heard = (m: ToolMessage) => {
    if (m.t === "size") setHeight(Math.min(MAX_HEIGHT, Math.ceil(m.h)));
    if (m.t === "save") {
      latest.current = m.data;
      saving.current?.call();
    }
    if (m.t === "alarm" || m.t === "clear") {
      alarm.current = m.t === "clear" ? null : { at: new Date(data.now().getTime() + m.secs * 1000).toISOString(), title: m.title || e.title };
      saving.current?.call();
    }
    if (m.t === "error") console.warn("tool", m.m);
    if (m.t === "ask") {
      const answer = asked.current++ < QUESTIONS ? api().askForTool(m.q).catch(() => "I can't answer that right now.") : Promise.resolve("That was enough questions for now.");
      void answer.then((text) => web.current?.injectJavaScript(answerScript(m.id, text)));
    }
  };
  return (
    <WebView
      ref={web}
      key={page}
      {...CLOSED}
      source={{ html: page, baseUrl: "about:blank" }}
      onMessage={(x) => {
        const m = readMessage(x.nativeEvent.data);
        if (m) heard(m);
      }}
      showsVerticalScrollIndicator={false}
      scrollEnabled={height >= MAX_HEIGHT}
      style={{ height, backgroundColor: "transparent" }}
    />
  );
}

const STAGES: Record<ToolStage, string> = { building: "Building it. This takes about ten seconds.", trying: "Trying it out.", repairing: "Something was off. Fixing it." };

/** A tool, or how far it is. `page` leaves out the title, which its own page already has. */
export function ToolCard({ e, page }: { e: Entry; page?: boolean }) {
  const c = useColors();
  const { tools } = useCore();
  const state = useStore(tools.store, (s) => s[e.id]);
  const asked = askedOf(e);
  const html = htmlOf(e);
  useEffect(() => {
    if (asked && tools.due(e.id)) void tools.build(e.id);
  }, [asked, e.id, tools]);
  return (
    <View testID={`tool-${e.id}`} style={{ backgroundColor: c.surface, borderRadius: radius.card, padding: 18 }}>
      {page ? null : (
        <Press sink={0.99} accessibilityLabel={e.title} onPress={() => router.push({ pathname: "/item/[id]", params: { id: e.id } })} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <Icon name="tool" size={15} c="ink3" />
          <T v="label" c="ink2" lines={1} style={{ flex: 1 }}>
            {e.title}
          </T>
          <Icon name="chevronRight" size={16} c="faint" />
        </Press>
      )}
      {html ? <Box e={e} html={html} /> : null}
      {state?.stage ? (
        <View style={{ marginTop: html ? 14 : 0, gap: 4 }} accessibilityLiveRegion="polite">
          <Working />
          <T v="small" c="ink3">
            {STAGES[state.stage]}
          </T>
        </View>
      ) : asked ? (
        <View style={{ marginTop: html ? 14 : 0, gap: 12 }}>
          <T v="small" c="ink2">
            {state?.problem ?? "Not built yet."}
          </T>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button small icon="retry" label="Try again" testID="tool-retry" onPress={() => void tools.build(e.id)} />
            {html ? <Button small kind="plain" label="Leave it as it is" onPress={() => tools.forget(e.id)} /> : null}
          </View>
        </View>
      ) : null}
      {page && html && !state?.stage ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 18 }}>
          <Button small icon="edit" label="Change it" testID="tool-change" onPress={() => openAssistant({ compose: "1", focus: e.id })} />
          {typeof e.attrs?.before === "string" ? (
            <Button small icon="undo" label="The one before" testID="tool-back" onPress={() => { haptic(); tools.back(e.id); }} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

// ---- Trials ---------------------------------------------------------------------------------------------------

type Job = { n: number; html: string; data: unknown; done(problems: string[]): void };
const useLab = create<{ jobs: Job[] }>(() => ({ jobs: [] }));
const TRIAL_MS = 9000;
let count = 0;

/** Opens a tool out of sight, presses its buttons, and says what went wrong. */
export const tryTool: Trial = (html, data) =>
  new Promise((resolve) => {
    const n = ++count;
    const done = (problems: string[]) => {
      clearTimeout(timer);
      useLab.setState((s) => ({ jobs: s.jobs.filter((j) => j.n !== n) }));
      resolve(problems);
    };
    const timer = setTimeout(() => done(["it never finished loading"]), TRIAL_MS);
    useLab.setState((s) => ({ jobs: [...s.jobs, { n, html, data, done }] }));
  });

/** Where trials happen. Mounted once, and never seen. */
export function ToolLab() {
  const job = useLab((s) => s.jobs[0]);
  return job ? <Bench key={job.n} job={job} /> : null;
}

function Bench({ job }: { job: Job }) {
  const theme = useToolTheme();
  const [page] = useState(() => toolPage(job.html, job.data, theme, true));
  const problems = useRef<string[]>([]);
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: "absolute", left: 0, top: 0, width: 340, height: 480, opacity: 0 }}>
      <WebView
        {...CLOSED}
        source={{ html: page, baseUrl: "about:blank" }}
        onMessage={(x) => {
          const m = readMessage(x.nativeEvent.data);
          if (m?.t === "error") problems.current.push(m.m);
          if (m?.t === "ready") job.done(m.words || problems.current.length ? problems.current : ["it shows nothing"]);
        }}
      />
    </View>
  );
}
