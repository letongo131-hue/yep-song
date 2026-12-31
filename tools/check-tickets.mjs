// Proves the ticket set: node check-tickets.mjs loto-tickets.json
import { readFileSync } from "node:fs";
const { tickets } = JSON.parse(readFileSync(process.argv[2] ?? "loto-tickets.json", "utf8"));
const fail = (m) => { console.error("FAIL", m); process.exit(1); };
const col = (n) => (n === 90 ? 8 : Math.floor(n / 10));
if (tickets.length !== 52) fail("needs 52 tickets");
const rows = [], owner = new Map();
for (const t of tickets) {
  if (t.blocks.length !== 3) fail("3 blocks");
  for (const b of t.blocks) {
    if (b.length !== 3 || new Set(b.flat()).size !== 15) fail(`ticket ${t.ticket}: a block needs 3 rows and 15 different numbers`);
    for (const r of b) {
      if (r.length !== 5 || new Set(r.map(col)).size !== 5 || r.some((n) => n < 1 || n > 90)) fail(`ticket ${t.ticket}: bad row ${r}`);
      const key = [...r].sort((x, y) => x - y).join();
      if (owner.has(key)) fail(`row ${key} appears twice`);
      owner.set(key, t.ticket); rows.push({ t: t.ticket, r, s: new Set(r) });
    }
  }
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
console.log(`OK: 52 tickets, 468 different rows, ${pairs} possible clashes checked, no draw can give two tables the first full row together`);
