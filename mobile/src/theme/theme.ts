import { useColorScheme, type TextStyle } from "react-native";
import { dark, light, type Colors } from "./colors";

export type { Colors };
export type ColorName = Exclude<keyof Colors, "hues">;

export const useColors = (): Colors => (useColorScheme() === "dark" ? dark : light);
/** Venture colours that read on the dark hero card, whichever theme is on. */
export const heroHues = dark.hues;

const geist = (fontWeight: "400" | "500" | "600" | "700", fontSize: number, lineHeight: number, letterSpacing: number): TextStyle => ({
  fontFamily: "Geist",
  fontWeight,
  fontSize,
  lineHeight,
  letterSpacing,
  includeFontPadding: false,
});

export const type = {
  display: geist("600", 30, 36, -0.8),
  title: geist("600", 23, 29, -0.5),
  heading: geist("600", 17, 23, -0.2),
  item: geist("500", 16, 21, -0.15),
  body: geist("400", 16, 24, -0.1),
  label: geist("500", 14, 19, -0.05),
  small: geist("400", 13, 18, 0),
  tiny: geist("500", 11, 14, 0.1),
} satisfies Record<string, TextStyle>;
export type TypeName = keyof typeof type;

/** The page margin. */
export const EDGE = 20;
export const radius = { control: 12, card: 20, sheet: 28 } as const;
/** Minimum size of anything that can be tapped. */
export const TOUCH = 48;
