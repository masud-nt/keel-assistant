/**
 * Ink on paper. Colour is kept for two meanings: which venture something belongs to, and that something is urgent.
 * Everything else, primary buttons included, is a shade of ink.
 */
export const light = {
  paper: "#F4F5F3",
  surface: "#FFFFFF",
  /** Fields and quiet buttons. */
  field: "#EAECE9",
  line: "#DFE2DD",
  ink: "#15181D",
  ink2: "#535A64",
  ink3: "#6A717B",
  /** Marks that carry no text: empty circles, handles, ticks to come. */
  faint: "#B4B9BE",
  onInk: "#F7F8F6",
  /** The one card per screen that should be read first. */
  hero: "#15181D",
  onHero: "#F7F8F6",
  onHero2: "#A9B0B8",
  heroField: "#2A2F36",
  urgent: "#C2361D",
  urgentSoft: "#F9E7E2",
  shade: "rgba(16,18,22,0.42)",
  // Eight, in an order where neighbours stay apart for colour-blind eyes too (checked in both themes). No red: that means late.
  hues: ["#2F62D9", "#C2408A", "#4C8A1E", "#7A4FE0", "#0A8F80", "#C27A0E", "#1590C4", "#B4532A"],
};
export type Colors = typeof light;

export const dark: Colors = {
  paper: "#0F1114",
  surface: "#181B1F",
  field: "#23272D",
  line: "#282D33",
  ink: "#ECEEF0",
  ink2: "#A7AEB7",
  ink3: "#878F99",
  faint: "#4B525B",
  onInk: "#14171B",
  hero: "#1E2227",
  onHero: "#ECEEF0",
  onHero2: "#A7AEB7",
  heroField: "#2E343B",
  urgent: "#FF8268",
  urgentSoft: "#38211C",
  shade: "rgba(0,0,0,0.6)",
  hues: ["#5B8DF0", "#DB62A6", "#6BA636", "#9A7DF2", "#1FA796", "#CF8F1F", "#2FA6D9", "#D0703F"],
};
