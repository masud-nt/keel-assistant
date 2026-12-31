import { Children, Fragment, useEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from "react";
import { AppState, StyleSheet, TextInput, useWindowDimensions, View, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, withRepeat, withSequence, withTiming } from "react-native-reanimated";
import { parseRich } from "../util/text";
import { radius, type, useColors, type TypeName } from "../theme/theme";
import { Button } from "./Button";
import { haptic } from "./haptics";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
import { Press } from "./Press";
import { T } from "./Text";

/** A heading over a list, with a count and something to do about it. */
export function Section({ title, count, action, onAction, late, style }: { title: string; count?: number; action?: string; onAction?: () => void; late?: boolean; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", minHeight: 40, marginTop: 20 }, style]} accessibilityRole="header">
      <T v="label" c={late ? "urgent" : "ink2"} style={{ fontWeight: "600" }}>
        {title}
      </T>
      {count ? (
        <T v="label" c={late ? "urgent" : "ink3"} num style={{ marginLeft: 7 }}>
          {count}
        </T>
      ) : null}
      <View style={{ flex: 1 }} />
      {action ? (
        <Press onPress={onAction} hitSlop={12} accessibilityLabel={action}>
          <T v="label" c="ink2">
            {action}
          </T>
        </Press>
      ) : null}
    </View>
  );
}

export const Rule = ({ inset = 0 }: { inset?: number }) => {
  const c = useColors();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.line, marginLeft: inset }} />;
};

/** What a screen says when there is nothing to list: why, and what to do about it. */
export function Empty({ icon, title, text, action, onAction }: { icon: IconName; title: string; text: string; action?: string; onAction?: () => void }) {
  const c = useColors();
  return (
    <View style={{ alignItems: "center", paddingVertical: 44, paddingHorizontal: 24 }}>
      <View style={{ width: 52, height: 52, borderRadius: 17, backgroundColor: c.field, alignItems: "center", justifyContent: "center", marginBottom: 16 }}>
        <Icon name={icon} size={24} c="ink2" />
      </View>
      <T v="heading" center>
        {title}
      </T>
      <T v="small" c="ink2" center style={{ marginTop: 6, maxWidth: 290, fontSize: 14, lineHeight: 20 }}>
        {text}
      </T>
      {action ? <Button label={action} onPress={onAction} small style={{ marginTop: 18 }} /> : null}
    </View>
  );
}

export type InputRef = ComponentRef<typeof TextInput>;
/** A text input that looks like the text it holds. With `multiline` it is as tall as its text. */
export function Field({ v = "body", style, ref, onContentSizeChange, ...rest }: TextInputProps & { v?: TypeName; ref?: Ref<InputRef> }) {
  const c = useColors();
  // React Native 0.88 measures a field only when it is first drawn. While someone types, a long text would be
  // cut off and a short one lose its line, so the height is ours to keep.
  const [height, setHeight] = useState<number>();
  const line = Math.ceil((type[v].lineHeight ?? 24) * Math.min(useWindowDimensions().fontScale, 1.35));
  return (
    <TextInput
      ref={ref}
      placeholderTextColor={c.ink3}
      cursorColor={c.ink}
      selectionColor={c.faint}
      maxFontSizeMultiplier={1.35}
      onContentSizeChange={(e) => {
        if (rest.multiline) setHeight(Math.ceil(e.nativeEvent.contentSize.height));
        onContentSizeChange?.(e);
      }}
      {...rest}
      style={[type[v], { lineHeight: undefined, color: c.ink, padding: 0, minHeight: line }, style, rest.multiline && height && rest.value !== "" ? { height } : undefined]}
    />
  );
}

/** Runs `save` when the app leaves the front or the page closes. By then nothing else saves what is still being typed. */
export function useLastChance(save: () => void): void {
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  useEffect(() => {
    const leaving = AppState.addEventListener("change", (state) => state !== "active" && latest.current());
    return () => {
      leaving.remove();
      latest.current();
    };
  }, []);
}

type EditTextProps = Omit<TextInputProps, "value" | "onChangeText"> & { v?: TypeName; ref?: Ref<InputRef>; value: string; onSave(text: string): void; /** An empty text goes back to what it was. */ required?: boolean; onDone?(): void };

/** Text that is changed where it stands. Saved when the keyboard goes away, the page closes or the app is left. */
export function EditText({ value, onSave, required, onDone, onFocus, onBlur, ...rest }: EditTextProps) {
  const [text, setText] = useState(value);
  const editing = useRef(false);
  const save = () => {
    const t = text.trim();
    if (t !== value.trim() && (t || !required)) onSave(t);
  };
  useLastChance(() => editing.current && save());
  // The assistant or another phone can change it too, but not under someone's fingers.
  useEffect(() => {
    if (!editing.current) setText(value);
  }, [value]);
  return (
    <Field
      {...rest}
      value={text}
      onChangeText={setText}
      onFocus={(e) => {
        editing.current = true;
        onFocus?.(e);
      }}
      onBlur={(e) => {
        editing.current = false;
        if (required && !text.trim()) setText(value);
        else save();
        onBlur?.(e);
        onDone?.();
      }}
    />
  );
}

function Switch({ on }: { on: boolean }) {
  const c = useColors();
  return (
    <Animated.View style={{ width: 48, height: 29, borderRadius: 15, padding: 3, backgroundColor: on ? c.ink : c.faint, transitionProperty: "backgroundColor", transitionDuration: 160 }}>
      <Animated.View style={{ width: 23, height: 23, borderRadius: 12, backgroundColor: on ? c.onInk : c.surface, transform: [{ translateX: on ? 19 : 0 }], transitionProperty: "transform", transitionDuration: 160 }} />
    </Animated.View>
  );
}

/** A choice between a few things that fit next to each other. */
export function Segments<V extends string>({ options, value, onChange }: { options: ReadonlyArray<{ value: V; label: string }>; value: V; onChange(v: V): void }) {
  const c = useColors();
  const [width, setWidth] = useState(0);
  const at = Math.max(0, options.findIndex((o) => o.value === value));
  const cell = width / options.length;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width - 6)} style={{ flexDirection: "row", backgroundColor: c.field, borderRadius: radius.control, padding: 3, height: 42 }}>
      {width ? (
        <Animated.View style={{ position: "absolute", left: 3, top: 3, bottom: 3, width: cell, borderRadius: radius.control - 3, backgroundColor: c.surface, transform: [{ translateX: at * cell }], transitionProperty: "transform", transitionDuration: 180 }} />
      ) : null}
      {options.map((o) => (
        <Press
          key={o.value}
          sink={1}
          accessibilityLabel={o.label}
          accessibilityState={{ selected: o.value === value }}
          onPress={() => {
            haptic();
            onChange(o.value);
          }}
          style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
        >
          <T v="label" c={o.value === value ? "ink" : "ink2"} lines={1}>
            {o.label}
          </T>
        </Press>
      ))}
    </View>
  );
}

/** The assistant's words. Understands bold and bullets. */
export function Rich({ text, v = "body", c = "ink" }: { text: string; v?: TypeName; c?: "ink" | "ink2" | "onHero" }) {
  return (
    <View style={{ gap: 6 }}>
      {parseRich(text).map((line, i) => {
        const words = line.spans.map((s, j) => (s.bold ? <T key={j} v={v} c={c} style={{ fontWeight: "600" }}>{s.text}</T> : s.text));
        return line.type === "p" ? (
          <T key={i} v={v} c={c} selectable>
            {words}
          </T>
        ) : (
          <View key={i} style={{ flexDirection: "row", gap: 8 }}>
            <T v={v} c="ink3" num>
              {line.mark}
            </T>
            <T v={v} c={c} selectable style={{ flex: 1 }}>
              {words}
            </T>
          </View>
        );
      })}
    </View>
  );
}

/** Something is being worked on: a dot that travels along a line. */
export function Working({ width = 44 }: { width?: number }) {
  const c = useColors();
  const at = useDerivedValue(() => withRepeat(withSequence(withTiming(0, { duration: 0 }), withTiming(1, { duration: 900 })), -1, true));
  const dot = useAnimatedStyle(() => ({ transform: [{ translateX: at.get() * (width - 8) }] }));
  return (
    <View accessibilityLabel="Working" style={{ width, height: 20, justifyContent: "center" }}>
      <View style={{ height: 2, borderRadius: 1, backgroundColor: c.line }} />
      <Animated.View style={[{ position: "absolute", width: 8, height: 8, borderRadius: 4, backgroundColor: c.ink }, dot]} />
    </View>
  );
}

/** Rows that belong together, on one card. */
export function Group({ title, children, note }: { title?: string; children: ReactNode; note?: string }) {
  const c = useColors();
  const rows = Children.toArray(children);
  return (
    <View style={{ marginTop: 24 }}>
      {title ? (
        <T v="label" c="ink2" accessibilityRole="header" style={{ fontWeight: "600", marginBottom: 9, marginLeft: 4 }}>
          {title}
        </T>
      ) : null}
      <View style={{ backgroundColor: c.surface, borderRadius: radius.card, paddingHorizontal: 16, paddingVertical: 3 }}>
        {rows.map((row, i) => (
          <Fragment key={i}>
            {i ? <Rule /> : null}
            {row}
          </Fragment>
        ))}
      </View>
      {note ? (
        <T v="small" c="ink3" style={{ marginTop: 9, marginHorizontal: 4 }}>
          {note}
        </T>
      ) : null}
    </View>
  );
}

/** One line of a menu or of settings. */
type RowText = { icon?: IconName; label: string; sub?: string; danger?: boolean };
const ROW: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 54 };

const RowStart = ({ icon, label, sub, danger }: RowText) => (
  <>
    {icon ? <Icon name={icon} size={20} c={danger ? "urgent" : "ink2"} /> : null}
    <View style={{ flex: 1, paddingVertical: 12 }}>
      <T v="item" c={danger ? "urgent" : "ink"}>
        {label}
      </T>
      {sub ? (
        <T v="small" c="ink3" style={{ marginTop: 2 }}>
          {sub}
        </T>
      ) : null}
    </View>
  </>
);

export function MenuRow({ value, onPress, right, testID, ...text }: RowText & { value?: string; onPress?: () => void; right?: ReactNode; testID?: string }) {
  const body = (
    <>
      <RowStart {...text} />
      {value ? (
        <T v="label" c="ink2" num lines={1} style={{ maxWidth: 180 }}>
          {value}
        </T>
      ) : null}
      {right ?? (onPress && !text.danger ? <Icon name="chevronRight" size={18} c="faint" /> : null)}
    </>
  );
  return onPress ? (
    <Press testID={testID} onPress={onPress} sink={0.99} accessibilityLabel={value ? `${text.label}, ${value}` : text.label} style={ROW}>
      {body}
    </Press>
  ) : (
    <View style={ROW}>{body}</View>
  );
}

/** Something that is on or off. The whole row switches it. */
export function ToggleRow({ value, onChange, testID, ...text }: RowText & { value: boolean; onChange(on: boolean): void; testID?: string }) {
  const flip = () => {
    haptic();
    onChange(!value);
  };
  return (
    <Press testID={testID} onPress={flip} sink={0.99} accessibilityRole="switch" accessibilityLabel={text.label} accessibilityHint={text.sub} accessibilityState={{ checked: value }} style={ROW}>
      <RowStart {...text} />
      <Switch on={value} />
    </Press>
  );
}
