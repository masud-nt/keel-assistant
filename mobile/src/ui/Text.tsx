import { Text, type TextProps } from "react-native";
import { type, useColors, type ColorName, type TypeName } from "../theme/theme";

export type TProps = TextProps & {
  v?: TypeName;
  c?: ColorName;
  /** Cut off after this many lines. */
  lines?: number;
  /** Digits of equal width, so times and counts line up. */
  num?: boolean;
  center?: boolean;
};

export function T({ v = "body", c = "ink", lines, num, center, style, ...rest }: TProps) {
  const colors = useColors();
  return (
    <Text
      numberOfLines={lines}
      maxFontSizeMultiplier={1.35}
      style={[type[v], { color: colors[c] }, num && { fontVariant: ["tabular-nums"] }, center && { textAlign: "center" }, style]}
      {...rest}
    />
  );
}
