import { useState } from "react";
import { ScrollView, View } from "react-native";
import { router } from "expo-router";
import { WebView } from "react-native-webview";
import type { Block } from "@pa/shared";
import { useCore, useData } from "../core/context";
import { radius, useColors } from "../theme/theme";
import { Rule } from "../ui/bits";
import { Button, Chip } from "../ui/Button";
import { haptic } from "../ui/haptics";
import { ItemRow } from "../ui/ItemRow";
import { showToast } from "../ui/overlay";
import { useRows } from "../ui/sheets";
import { T } from "../ui/Text";
import { sandboxed } from "./sandbox";

type Of<K extends Block["type"]> = Extract<Block, { type: K }>;

/** A piece of UI the assistant asked for. `onSay` answers a choice; without it the choices are only shown. */
export function BlockView({ block, onSay }: { block: Block; onSay?: (text: string) => void }) {
  if (block.type === "choices") return <Choices options={block.options} onSay={onSay} />;
  return (
    <Frame title={block.title}>
      {block.type === "list" ? <Items ids={block.ids} /> : null}
      {block.type === "table" ? <Table b={block} /> : null}
      {block.type === "stats" ? <Stats b={block} /> : null}
      {block.type === "chart" ? <Bars b={block} /> : null}
      {block.type === "timeline" ? <Timeline b={block} /> : null}
      {block.type === "checklist" ? <Checks b={block} /> : null}
      {block.type === "html" ? <Html html={block.html} /> : null}
    </Frame>
  );
}

function Frame({ title, children }: { title?: string; children: React.ReactNode }) {
  const c = useColors();
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: radius.card, paddingHorizontal: 16, paddingVertical: 14 }}>
      {title ? (
        <T v="label" c="ink2" style={{ marginBottom: 8, fontWeight: "600" }}>
          {title}
        </T>
      ) : null}
      {children}
    </View>
  );
}

function Items({ ids }: { ids: string[] }) {
  const c = useColors();
  const entries = useData((s) => s.entries);
  const row = useRows();
  const items = ids.flatMap((id) => entries.get(id) ?? []).filter((e) => !e.deleted_at);
  if (!items.length) return <T c="ink3">These are gone now.</T>;
  return (
    <View style={{ marginVertical: -6 }}>
      {items.map((e) => (
        <ItemRow key={e.id} {...row(e)} back={c.surface} />
      ))}
    </View>
  );
}

function Choices({ options, onSay }: { options: string[]; onSay?: (text: string) => void }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {options.map((o) => (
        <Chip key={o} label={o} onPress={onSay && (() => onSay(o))} />
      ))}
    </View>
  );
}

const NUMBER = /^[-+]?[$€£৳]?[\d,.]+\s?(%|[a-z]{1,3})?$/i;
const COLUMN = { min: 84, max: 200 };

function Table({ b }: { b: Of<"table"> }) {
  const width = (i: number) => {
    const longest = Math.max(b.columns[i].length, ...b.rows.map((r) => (r[i] ?? "").length));
    return Math.min(COLUMN.max, Math.max(COLUMN.min, longest * 8 + 18));
  };
  const right = b.columns.map((_, i) => b.rows.length > 0 && b.rows.every((r) => !r[i] || NUMBER.test(r[i].trim())));
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16 }}>
      <View>
        <View style={{ flexDirection: "row", paddingBottom: 8 }}>
          {b.columns.map((name, i) => (
            <T key={i} v="small" c="ink3" style={{ width: width(i), paddingRight: 14, textAlign: right[i] ? "right" : "left" }}>
              {name}
            </T>
          ))}
        </View>
        {b.rows.map((r, j) => (
          <View key={j}>
            <Rule />
            <View style={{ flexDirection: "row", paddingVertical: 9 }}>
              {b.columns.map((_, i) => (
                <T key={i} v="label" num={right[i]} style={{ width: width(i), paddingRight: 14, fontWeight: i ? "400" : "500", textAlign: right[i] ? "right" : "left" }}>
                  {r[i] ?? ""}
                </T>
              ))}
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const Stats = ({ b }: { b: Of<"stats"> }) => (
  <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 14 }}>
    {b.items.map((s, i) => (
      <View key={i} style={{ width: b.items.length === 1 ? "100%" : b.items.length === 3 ? "33.3%" : "50%", paddingRight: 10 }}>
        <T v="title">{s.value}</T>
        <T v="small" c="ink2">
          {s.label}
        </T>
      </View>
    ))}
  </View>
);

const plainNumber = (n: number) => (Math.abs(n) >= 10_000 ? `${(n / 1000).toFixed(n % 1000 ? 1 : 0)}K` : Number.isInteger(n) ? n.toLocaleString("en-US") : n.toFixed(1));

/** Amounts side by side. One colour: length already says which is more. */
function Bars({ b }: { b: Of<"chart"> }) {
  const c = useColors();
  const most = Math.max(...b.bars.map((x) => Math.abs(x.value)), 0) || 1;
  return (
    <View style={{ gap: 11 }}>
      {b.bars.map((x, i) => (
        <View key={i} accessible accessibilityLabel={`${x.label}: ${x.value}${b.unit ? ` ${b.unit}` : ""}`}>
          <T v="small" c="ink2" lines={1}>
            {x.label}
          </T>
          <View style={{ flexDirection: "row", alignItems: "center", marginTop: 4, gap: 8 }}>
            <View style={{ width: `${(Math.abs(x.value) / most) * 74}%`, minWidth: 2, height: 12, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: c.ink }} />
            <T v="label" num>
              {plainNumber(x.value)}
              {b.unit ? ` ${b.unit}` : ""}
            </T>
          </View>
        </View>
      ))}
    </View>
  );
}

function Timeline({ b }: { b: Of<"timeline"> }) {
  const c = useColors();
  return (
    <View>
      {b.items.map((x, i) => (
        <View key={i} style={{ flexDirection: "row", gap: 12 }}>
          <View style={{ alignItems: "center", width: 10 }}>
            <View style={{ width: 2, height: 7, backgroundColor: i ? c.line : "transparent" }} />
            <View style={{ width: 9, height: 9, borderRadius: 4.5, backgroundColor: c.ink }} />
            <View style={{ width: 2, flex: 1, backgroundColor: i < b.items.length - 1 ? c.line : "transparent" }} />
          </View>
          <View style={{ flex: 1, paddingBottom: i < b.items.length - 1 ? 14 : 0 }}>
            <T v="small" c="ink2" num>
              {x.when}
            </T>
            <T v="body" style={{ lineHeight: 21 }}>
              {x.text}
            </T>
          </View>
        </View>
      ))}
    </View>
  );
}

/** A list the assistant made up. It isn't stored until the user keeps it. */
function Checks({ b }: { b: Of<"checklist"> }) {
  const c = useColors();
  const { edits } = useCore();
  const [kept, setKept] = useState<string>();
  const keep = () => {
    const id = edits.add({ kind: "task", title: b.title ?? b.items[0] ?? "List" });
    if (!id) return;
    edits.set(id, { attrs: { steps: b.items.map((t) => ({ t })) } });
    haptic("done");
    setKept(id);
    showToast("Kept as a task with steps");
  };
  const open = (id: string) => router.push({ pathname: "/item/[id]", params: { id } });
  return (
    <View>
      {b.items.map((t, i) => (
        <View key={i} style={{ flexDirection: "row", gap: 11, paddingVertical: 5 }}>
          <View style={{ width: 17, height: 17, borderRadius: 6, borderWidth: 1.8, borderColor: c.faint, marginTop: 3 }} />
          <T style={{ flex: 1, lineHeight: 22 }}>{t}</T>
        </View>
      ))}
      <Button small label={kept ? "Open it" : "Keep this list"} icon={kept ? "arrowRight" : "plus"} onPress={() => (kept ? open(kept) : keep())} style={{ alignSelf: "flex-start", marginTop: 10 }} />
    </View>
  );
}

const MAX_HEIGHT = 640;
const MEASURE = `(function(){var s=function(){window.ReactNativeWebView.postMessage(String(document.body.scrollHeight))};s();new ResizeObserver(s).observe(document.body)})();true;`;

/** Something drawn in HTML when nothing native fits. The page can't run scripts, load anything or go anywhere. */
function Html({ html }: { html: string }) {
  const c = useColors();
  const [height, setHeight] = useState(120);
  return (
    <WebView
      source={{ html: sandboxed(html, { ink: c.ink, ink2: c.ink2, line: c.line, surface: c.surface }), baseUrl: "about:blank" }}
      // An address that isn't on this list would be opened in the browser, so everything is, and then nothing is let through.
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={(r) => r.url === "about:blank"}
      injectedJavaScript={MEASURE}
      onMessage={(e) => {
        const n = Number(e.nativeEvent.data);
        if (n > 0) setHeight(Math.min(MAX_HEIGHT, Math.ceil(n)));
      }}
      setSupportMultipleWindows={false}
      allowFileAccess={false}
      domStorageEnabled={false}
      javaScriptCanOpenWindowsAutomatically={false}
      showsVerticalScrollIndicator={false}
      scrollEnabled={height >= MAX_HEIGHT}
      style={{ height, backgroundColor: "transparent" }}
      androidLayerType="software"
    />
  );
}
