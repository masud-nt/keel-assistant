// The sound of an urgent alarm: a ship's bell struck in pairs, getting louder. Usage: node scripts/make-bell.mjs assets/keel_bell.wav
import { writeFileSync } from "node:fs";

const RATE = 22_050;
const SECONDS = 20;
const BASE = 830;
/** Jean-Claude Risset's bell: how high, how loud and how long each partial rings, next to the others. */
const PARTIALS = [[0.56, 1, 1], [0.56, 0.67, 0.9, 1], [0.92, 1, 0.65], [0.92, 1.8, 0.55, 1.7], [1.19, 2.67, 0.325], [1.7, 1.67, 0.35], [2, 1.46, 0.25], [2.74, 1.33, 0.2], [3, 1.33, 0.15], [3.76, 1, 0.1], [4.07, 1.33, 0.075]];
const RING = 2.6;

const out = new Float64Array(RATE * SECONDS);
const strike = (at, loud) => {
  for (const [ratio, amp, length, offset = 0] of PARTIALS) {
    const f = BASE * ratio + offset;
    const n = Math.min(out.length - Math.floor(at * RATE), Math.floor(RING * length * RATE));
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      // A few milliseconds to speak, so it doesn't click, then a long fall.
      out[Math.floor(at * RATE) + i] += loud * amp * Math.min(1, t / 0.004) * Math.exp((-6.9 * t) / (RING * length)) * Math.sin(2 * Math.PI * f * t);
    }
  }
};
for (let pair = 0; pair * 1.9 < SECONDS - 2; pair++) {
  const loud = Math.min(1, 0.35 + pair * 0.13);
  strike(pair * 1.9, loud);
  strike(pair * 1.9 + 0.42, loud * 0.92);
}
// A bell is all attack. Rounding its peaks off leaves room to make the ringing itself louder.
const top = out.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
for (let i = 0; i < out.length; i++) out[i] = Math.tanh((out[i] / top) * 3.2);
const peak = out.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
const fade = 0.4 * RATE;
const pcm = Buffer.alloc(44 + out.length * 2);
pcm.write("RIFF", 0); pcm.writeUInt32LE(36 + out.length * 2, 4); pcm.write("WAVEfmt ", 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22);
pcm.writeUInt32LE(RATE, 24); pcm.writeUInt32LE(RATE * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write("data", 36); pcm.writeUInt32LE(out.length * 2, 40);
out.forEach((x, i) => pcm.writeInt16LE(Math.round((x / peak) * 0.94 * Math.min(1, (out.length - i) / fade) * 32_767), 44 + i * 2));
writeFileSync(process.argv[2], pcm);
console.log(`${process.argv[2]}: ${SECONDS} s, ${Math.round(pcm.length / 1024)} KB, loudest before levelling ${top.toFixed(2)}`);
