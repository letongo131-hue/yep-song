// Writes the six original sound effects to public/sfx. Run: node tools/make-sfx.mjs
import { mkdirSync, writeFileSync } from "node:fs";
const RATE = 24000, TAU = Math.PI * 2;
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

function save(name, seconds, sample) {
  const n = Math.floor(seconds * RATE), x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = sample(i / RATE);
  const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0.001);
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round((x[i] / peak) * 26000 * Math.min(1, (n - i) / 400)), 44 + i * 2);
  writeFileSync(`public/sfx/${name}.wav`, b);
}
const bell = (t, f, at, decay) => (t < at ? 0 : Math.exp(-(t - at) * decay) * (Math.sin(TAU * f * (t - at)) + 0.35 * Math.sin(TAU * f * 2.01 * (t - at)) + 0.12 * Math.sin(TAU * f * 3.98 * (t - at))));
const rush = (cut) => { let a = 0, b = 0; return (t) => { const k = cut(t); a += k * (rand() - a); b += k * (a - b); return b; }; };
mkdirSync("public/sfx", { recursive: true });

let ph = 0;
save("drop", 0.42, (t) => { ph += (TAU * (420 + 900 * Math.min(1, t * 9) ** 2)) / RATE; return Math.sin(ph) * Math.exp(-t * 15) * Math.min(1, t * 300); });
save("tick", 0.16, (t) => (Math.sin(TAU * 880 * t) + 0.4 * Math.sin(TAU * 1320 * t)) * Math.exp(-t * 38));
let lp = 0; const thud = rush(() => 0.12);
save("lock", 1.1, (t) => { lp += (TAU * (52 + 120 * Math.exp(-t * 16))) / RATE; return Math.sin(lp) * Math.exp(-t * 4.5) + thud(t) * Math.exp(-t * 9) * 0.9; });
const open = rush((t) => 0.02 + 0.22 * Math.min(1, t / 1.1));
save("reveal", 3.4, (t) => open(t) * 2.4 * Math.min(1, t / 0.9) * Math.exp(-Math.max(0, t - 1) * 2.2)
  + [392, 493.9, 587.3, 784].reduce((s, f, i) => s + bell(t, f, 0.95 + i * 0.07, 1.7) * 0.32, 0));
const surf = rush((t) => 0.015 + 0.2 * Math.exp(-(((t - 1.3) / 0.6) ** 2)));
save("wave", 3.2, (t) => surf(t) * (0.12 + Math.exp(-(((t - 1.35) / 0.65) ** 2)) * 2));
save("win", 4.6, (t) => [[392, 0], [523.3, 0.2], [659.3, 0.4], [784, 0.6], [1046.5, 0.95], [784, 0.95], [659.3, 0.95], [523.3, 0.95]]
  .reduce((s, [f, at]) => s + bell(t, f, at, at > 0.9 ? 1.15 : 3), 0));
