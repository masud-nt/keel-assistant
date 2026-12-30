import type { ColorValue } from "react-native";
import { useColors, type ColorName } from "../theme/theme";
import { icons, type IconName } from "./icons";

type Props = { name: IconName; size?: number; c?: ColorName; color?: ColorValue; weight?: number };

export function Icon({ name, size = 20, c = "ink", color, weight = 1.9 }: Props) {
  const colors = useColors();
  const Glyph = icons[name];
  return <Glyph size={size} color={(color ?? colors[c]) as string} strokeWidth={weight} />;
}
