import type { ReactNode } from "react";
import { ActivityIndicator, View, type StyleProp, type ViewStyle } from "react-native";
import { radius, useColors } from "../theme/theme";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
import { Press } from "./Press";
import { T } from "./Text";

type Kind = "primary" | "quiet" | "plain" | "danger";
type Props = { label: string; onPress?: () => void; kind?: Kind; icon?: IconName; small?: boolean; disabled?: boolean; /** Something is on its way: it can't be pressed again, but doesn't look switched off. */ busy?: boolean; fill?: boolean; /** Drawn before the words, instead of an icon. */ front?: ReactNode; style?: StyleProp<ViewStyle>; testID?: string };

export function Button({ label, onPress, kind = "quiet", icon, small, disabled, busy, fill, front: logo, style, testID }: Props) {
  const c = useColors();
  const back = { primary: c.ink, quiet: c.field, plain: "transparent", danger: c.urgentSoft }[kind];
  const front = { primary: c.onInk, quiet: c.ink, plain: c.ink2, danger: c.urgent }[kind];
  return (
    <Press
      testID={testID}
      onPress={busy ? undefined : onPress}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityState={{ busy: !!busy }}
      hitSlop={small ? 6 : 2}
      style={[
        { height: small ? 36 : 48, paddingHorizontal: small ? 14 : 20, borderRadius: small ? 18 : 24, backgroundColor: back, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: small ? 6 : 8 },
        fill && { flex: 1 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={front} /> : icon ? <Icon name={icon} size={small ? 16 : 18} color={front} weight={2} /> : logo}
      <T v={small ? "label" : "item"} lines={1} style={{ color: front }}>
        {label}
      </T>
    </Press>
  );
}

type IconButtonProps = { icon: IconName; label: string; onPress?: () => void; onLongPress?: () => void; filled?: boolean; size?: number; disabled?: boolean; testID?: string };

/** `label` is what a screen reader says. */
export function IconButton({ icon, label, onPress, onLongPress, filled, size = 22, disabled, testID }: IconButtonProps) {
  const c = useColors();
  return (
    <Press testID={testID} onPress={onPress} onLongPress={onLongPress} disabled={disabled} accessibilityLabel={label} sink={0.92} hitSlop={4} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
      {filled ? (
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}>
          <Icon name={icon} size={size - 2} c="onInk" weight={2.1} />
        </View>
      ) : (
        <Icon name={icon} size={size} c="ink2" />
      )}
    </Press>
  );
}

type ChipProps = { label: string; icon?: IconName; dot?: string; on?: boolean; onPress?: () => void; onClear?: () => void; testID?: string };

/** A small choice. `on` marks the chosen one. */
export function Chip({ label, icon, dot, on, onPress, onClear, testID }: ChipProps) {
  const c = useColors();
  const front = on ? c.onInk : c.ink;
  return (
    <Press testID={testID} onPress={onPress} accessibilityLabel={label} accessibilityState={{ selected: !!on }} hitSlop={6} style={{ height: 36, borderRadius: 18, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: on ? c.ink : c.field }}>
      {dot ? <View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: dot }} /> : null}
      {icon ? <Icon name={icon} size={15} color={on ? c.onInk : c.ink2} weight={2} /> : null}
      <T v="label" lines={1} style={{ color: front, maxWidth: 220 }}>
        {label}
      </T>
      {onClear ? (
        <Press onPress={onClear} accessibilityLabel={`Remove ${label}`} hitSlop={10} style={{ marginRight: -4 }}>
          <Icon name="close" size={15} color={on ? c.onInk : c.ink3} />
        </Press>
      ) : null}
    </Press>
  );
}

/** A venture's colour. */
export const Dot = ({ color, size = 9 }: { color: string; size?: number }) => <View style={{ width: size, height: size, borderRadius: size / 3, backgroundColor: color }} />;

export const Card = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => {
  const c = useColors();
  return <View style={[{ backgroundColor: c.surface, borderRadius: radius.card, padding: 18 }, style]}>{children}</View>;
};
