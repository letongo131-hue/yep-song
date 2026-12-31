// Proves the ticket set: node tools/check-tickets.mjs src/loto/tickets.json
// The single-winner proof needs data/no-prize.json, which is private. Without it (on GitHub), the file must be the one already proven.
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const PROVEN = "a73a8081d4b7368cb4517b8a1086e7e771d5b851abbf006ae5897524b992afd8";
const text = readFileSync(process.argv[2] ?? "src/loto/tickets.json", "utf8"), { tickets, max, mode } = JSON.parse(text);
const noPrize = existsSync("data/no-prize.json") ? JSON.parse(readFileSync("data/no-prize.json", "utf8")) : null;
const fail = (m) => { console.error("FAIL", m); process.exit(1); };
const col = (n) => (max === 90 ? (n === 90 ? 8 : Math.floor(n / 10)) : Array.from({ length: 9 }, (_, c) => Math.round(((c + 1) * max) / 9)).findIndex((end) => n <= end));
if (tickets.length !== 54 || tickets.some((t, i) => t.ticket !== i + 1)) fail("needs tickets 1 to 54");
const rows = [], owner = new Map();
for (const t of tickets) {
  if (t.blocks.length !== 3) fail("3 blocks");
  for (const b of t.blocks) {
    if (b.length !== 3 || new Set(b.flat()).size !== 15) fail(`ticket ${t.ticket}: a block needs 3 rows and 15 different numbers`);
    for (const r of b) {
      if (r.length !== 5 || new Set(r.map(col)).size !== 5 || r.some((n) => !Number.isInteger(n) || n < 1 || n > max)) fail(`ticket ${t.ticket}: bad row ${r}`);
      const key = [...r].sort((x, y) => x - y).join();
      if (owner.has(key)) fail(`row ${key} appears twice`);
      owner.set(key, t.ticket); if (!noPrize?.includes(t.ticket)) rows.push({ t: t.ticket, r, s: new Set(r) });
    }
  }
}
if (mode === "ordinary") { console.log(`OK: 54 tickets, numbers 1-${max}. Ordinary set: a first win can be shared`); process.exit(0); }
if (!noPrize) {
  if (createHash("sha256").update(text).digest("hex") !== PROVEN) fail("the tickets changed since they were proven");
  console.log(`OK: 54 tickets, numbers 1-${max}, the same file that was proven`);
  process.exit(0);
}
// Two tables can only fill rows A and B with the same number x if nobody has won before.
// So for every such pair, some row must fit inside the other numbers of A and B: its owner wins first.
let pairs = 0;
for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
  const A = rows[i], B = rows[j];
  if (A.t === B.t) continue;
  for (const x of A.r) if (B.s.has(x)) {
    const u = new Set([...A.r, ...B.r]); u.delete(x); pairs++;
    if (!rows.some((c) => c.r.every((n) => u.has(n)))) fail(`tie possible: ${A.r} and ${B.r}`);
  }
}
console.log(`OK: 54 tickets, numbers 1-${max}, ${rows.length} rows that can win, ${pairs} possible clashes checked, no draw can give two of the 49 prize tables the first full row together`);
