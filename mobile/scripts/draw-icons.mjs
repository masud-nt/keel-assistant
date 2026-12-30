// Keel's mark: a K made of a mast, a line and the curve of a hull.
// eslint-disable-next-line import/no-unresolved -- only needed here: npm i --no-save sharp
import sharp from "sharp";
import { mkdirSync } from "node:fs";
const out = process.argv[2];
mkdirSync(out, { recursive: true });
const INK = "#15181D", PAPER = "#F4F5F3";
/** Drawn on a 100-unit square, centred on (50, 50). */
const mark = (c) => `<g transform="translate(-2 0)" fill="${c}"><rect x="24" y="18" width="11" height="64"/><path d="M41 47.5 L66.5 18 H80 L54 47.5 Z"/><path d="M41 52.5 H76 A 35 29.5 0 0 1 41 82 Z"/></g>`;
const svg = (size, inner, bg) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">${bg ? `<rect width="100" height="100" fill="${bg}"/>` : ""}${inner}</svg>`);
const scaled = (s, c) => `<g transform="translate(${50 - 50 * s} ${50 - 50 * s}) scale(${s})">${mark(c)}</g>`;
const save = (name, buf) => sharp(buf).png().toFile(`${out}/${name}`);
await Promise.all([
  save("icon.png", svg(1024, scaled(0.7, PAPER), INK)),
  // Android crops adaptive icons to the middle 66%, so the mark is smaller there.
  save("android-icon-foreground.png", svg(1024, scaled(0.52, PAPER))),
  save("android-icon-monochrome.png", svg(1024, scaled(0.52, "#FFFFFF"))),
  save("splash-icon.png", svg(1024, scaled(0.62, INK))),
  save("splash-icon-dark.png", svg(1024, scaled(0.62, PAPER))),
  save("notification-icon.png", svg(96, scaled(1.1, "#FFFFFF"))),
  save("favicon.png", svg(48, scaled(0.8, PAPER), INK)),
]);
