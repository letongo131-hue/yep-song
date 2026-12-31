// Makes the 54 Lô tô tickets. Run once, before anything is printed: node tools/make-tickets.mjs <single|ordinary> <highest number> <seed>
// Reads the tables without prizes from data/no-prize.json, which is never committed.
// single:   no two of the 49 ordinary tables can fill their first row on the same number. Works for 50, 80 and 90.
// ordinary: like shop tickets. Faster, but the first win is sometimes shared.
// The five tables without prizes get rows of their own, outside that guarantee.
import { readFileSync, writeFileSync } from "node:fs";
const [mode, maxText, seedText = "1"] = process.argv.slice(2), MAX = Number(maxText), NO_PRIZE = JSON.parse(readFileSync("data/no-prize.json", "utf8")), TABLES = 54;
const GROUPS = { 50: [9, 9, 8, 8, 8, 7], 80: [9, 8, 8, 8, 8, 7, 7, 7, 7, 6, 5], 90: [8, 8, 8, 8, 8, 8, 8, 7, 7, 6, 5] };
let s = Number(seedText) >>> 0;
const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const col = MAX === 90 ? (n) => (n === 90 ? 8 : Math.floor(n / 10)) : (n) => { for (let c = 0; ; c++) if (n <= Math.round(((c + 1) * MAX) / 9)) return c; };
const columns = Array.from({ length: 9 }, (_, c) => Array.from({ length: MAX }, (_, i) => i + 1).filter((n) => col(n) === c));
const choose = (a, k) => (k === 0 ? [[]] : a.flatMap((x, i) => choose(a.slice(i + 1), k - 1).map((r) => [x, ...r])));
const sorted = (r) => [...r].sort((a, b) => a - b);

function ordinary(tables) {
  const seen = new Set(), out = [];
  while (out.length < tables * 3) {
    const used = new Set(), block = [];
    while (block.length < 3) {
      const row = sorted(shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8]).slice(0, 5).map((c) => shuffle([...columns[c]])[0]));
      if (seen.has(row.join()) || row.some((n) => used.has(n))) continue;
      seen.add(row.join()); row.forEach((n) => used.add(n)); block.push(row);
    }
    out.push(block);
  }
  return Array.from({ length: tables }, (_, i) => out.slice(i * 3, i * 3 + 3));
}

function single() {
  const sizes = GROUPS[MAX];
  if (!sizes) throw new Error(`no single-winner set for 1-${MAX}`);
  // Each group takes at most one number from a column, so every row fits the ticket.
  let groups;
  for (;;) {
    const left = columns.map((c) => shuffle([...c]));
    groups = sizes.map((size) => shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8]).sort((a, b) => left[b].length - left[a].length).slice(0, size).map((c) => left[c].pop()));
    if (groups.flat().every((n) => n !== undefined)) break;
  }
  const rows = groups.flatMap((g, i) => shuffle(choose(sorted(g), 5)).map((r) => ({ r, g: i })));
  if (rows.length !== 441) throw new Error("needs 441 rows");
  // Rows of one group share numbers, so a block takes each group at most once.
  const blocks = Array.from({ length: 147 }, () => []);
  rows.forEach((x, i) => blocks[i % 147].push(x));
  // How often a row of each group wins, by playing. Then even it out between tables.
  const win = sizes.map(() => 0), of = new Map(groups.flatMap((g, i) => g.map((n) => [n, i]))), all = Array.from({ length: MAX }, (_, i) => i + 1);
  for (let k = 0; k < 40000; k++) { const c = sizes.map(() => 0); for (const n of shuffle(all)) { const g = of.get(n); if (g !== undefined && ++c[g] === 5) { win[g]++; break; } } }
  const worth = sizes.map((_, g) => (win[g] / 40000 / rows.filter((x) => x.g === g).length) * 49);
  const tables = Array.from({ length: 49 }, (_, i) => shuffle(blocks.splice(0, 3), i));
  const share = (t) => t.flat().reduce((a, x) => a + worth[x.g], 0);
  for (let k = 0; k < 400000; k++) {
    const a = tables[Math.floor(rnd() * 49)], b = tables[Math.floor(rnd() * 49)]; if (a === b) continue;
    const p = a[Math.floor(rnd() * 3)], q = b[Math.floor(rnd() * 3)], i = Math.floor(rnd() * 3), j = Math.floor(rnd() * 3), x = p[i], y = q[j];
    if (x.g === y.g || p.some((z, n) => n !== i && z.g === y.g) || q.some((z, n) => n !== j && z.g === x.g)) continue;
    const before = (share(a) - 1) ** 2 + (share(b) - 1) ** 2;
    p[i] = y; q[j] = x;
    if ((share(a) - 1) ** 2 + (share(b) - 1) ** 2 > before) { p[i] = x; q[j] = y; }
  }
  return shuffle(tables.map((t) => shuffle(t.map((b) => shuffle(b).map((x) => x.r)))));
}

const open = mode === "single" ? single() : ordinary(TABLES - NO_PRIZE.length), taken = new Set(open.flat(2).map((r) => r.join()));
let closed; do closed = ordinary(NO_PRIZE.length); while (closed.flat(2).some((r) => taken.has(r.join())));
const tickets = Array.from({ length: TABLES }, (_, i) => ({ ticket: i + 1, blocks: NO_PRIZE.includes(i + 1) ? closed.pop() : open.pop() }));
writeFileSync("src/loto/tickets.json", JSON.stringify({ version: 2, mode, max: MAX, tickets }) + "\n");
