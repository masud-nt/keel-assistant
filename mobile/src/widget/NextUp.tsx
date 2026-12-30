import { Box, Column, Row, Spacer, Text } from "@expo/ui/jetpack-compose";
import { background, cornerRadius, fillMaxSize, fillMaxWidth, height, openURL, padding, size, width } from "@expo/ui/jetpack-compose/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

/** What the widget says from one moment on. */
export type Look = {
  from: number;
  /** "Wednesday" */
  day: string;
  /** "3 left, 1 late" */
  summary: string;
  items: Array<{ id: string; title: string; when: string; color: string }>;
};
export type NextUpProps = {
  /** Worked out ahead, oldest first, so the widget is right when nobody has opened the app for a while. */
  looks: Look[];
  /** Nobody is signed in. */
  out?: boolean;
};

/** Runs on its own, outside the app: only these components, no imports of our own. */
const NextUp = (props: NextUpProps, env: WidgetEnvironment) => {
  "widget";
  const dark = env.colorScheme === "dark";
  const paper = dark ? "#16191D" : "#FFFFFF";
  const ink = dark ? "#ECEEF0" : "#15181D";
  const muted = dark ? "#969DA6" : "#656C76";
  const field = dark ? "#23272D" : "#F0F1F0";
  const looks = props.looks || [];
  const look = looks.filter((l) => l.from <= Date.now()).pop() || looks[0] || { day: "Keel", summary: "", items: [] };
  const items = look.items.slice(0, 4);
  // The field sits at the bottom edge, whatever the height. The list takes the room above it.
  return (
    <Box contentAlignment="bottomStart" modifiers={[fillMaxSize(), background(paper), cornerRadius(24), padding(16, 14, 16, 14), openURL("keel://")]}>
      <Column modifiers={[fillMaxSize()]}>
        <Row modifiers={[fillMaxWidth()]} verticalAlignment="center">
          <Text color={ink} style={{ fontSize: 14, fontWeight: "600" }} maxLines={1}>{look.day}</Text>
          <Spacer modifiers={[width(8)]} />
          <Text color={muted} style={{ fontSize: 13 }} maxLines={1}>{look.summary}</Text>
        </Row>
        <Spacer modifiers={[height(8)]} />
        {items.length === 0 ? <Text color={muted} style={{ fontSize: 14 }}>{props.out ? "Sign in to see your day" : "Nothing left for today"}</Text> : null}
        {items.map((it) => (
          <Row key={it.id} modifiers={[fillMaxWidth(), padding(0, 3, 0, 3), openURL("keel://item/" + it.id)]} verticalAlignment="center">
            <Box modifiers={[size(4, 16), background(it.color), cornerRadius(2)]} />
            <Spacer modifiers={[width(10)]} />
            <Text color={muted} modifiers={[width(62)]} style={{ fontSize: 13 }} maxLines={1}>{it.when}</Text>
            <Text color={ink} style={{ fontSize: 14, fontWeight: "500" }} maxLines={1}>{it.title}</Text>
          </Row>
        ))}
      </Column>
      <Row modifiers={[fillMaxWidth(), background(field), cornerRadius(14), padding(12, 9, 12, 9), openURL("keel://assistant?compose=1")]} verticalAlignment="center">
        <Text color={muted} style={{ fontSize: 14 }} maxLines={1}>Tell Keel…</Text>
      </Row>
    </Box>
  );
};

export default createWidget<NextUpProps>("NextUp", NextUp, { looks: [] });
