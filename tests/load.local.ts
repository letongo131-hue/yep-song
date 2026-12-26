// Worst case on a local database left behind by test:game: Realtime off, everyone polling, 10 database connections.
import pg from "pg"; import { randomUUID as id } from "node:crypto";
const url = new URL(process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/song_test");
if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.pathname !== "/song_test") throw new Error("local song_test only");
const pool = new pg.Pool({ connectionString: url.href, max: 10 });
const q = (s: string, a: unknown[] = []) => pool.query(s, a);
const tables = (await q("select table_no, token from game.tables order by 1")).rows.map((t) => ({ ...t, dev: id() }));
for (const t of tables) await q("update game.tables set device_id=$1 where table_no=$2", [t.dev, t.table_no]);
await q(`insert into game.scores (round_no,table_no,correct,base,speed,streak,bonus) select r, t, true, 500, 100, 1, 0 from generate_series(1,4) r, generate_series(1,50) t on conflict do nothing`);
await q("update game.state set phase='leaderboard', round_no=4"); // heaviest state: standings
const key = (await q("select screen_key from game.state")).rows[0].screen_key, screen = id();
const jobs: Record<string, [number, () => Promise<unknown>]> = {
  "50 captains every 1 s": [50, () => { const t = tables[Math.floor(Math.random() * 50)]; return q("select get_captain_state($1,$2) x", [t.token, t.dev]); }],
  "500 waiting phones every 10 s": [50, () => q("select get_login_status($1) x", [tables[7].token])],
  "3 screens, 2 hosts every 1 s": [5, () => q("select get_screen_state($1,$2) x", [key, screen])],
  "flood of fake QR codes": [300, () => q("select join_table($1,$2) x", [id(), id()])],
};
const secs = 15;
await Promise.all(Object.entries(jobs).map(async ([name, [rate, run]]) => {
  const ms: number[] = []; let bytes = 0; const all: Promise<void>[] = []; const start = performance.now();
  for (let i = 0; i < rate * secs; i++) {
    await new Promise((r) => setTimeout(r, Math.max(0, start + (i * 1000) / rate - performance.now())));
    const t0 = performance.now();
    all.push(run().then((r: any) => { ms.push(performance.now() - t0); bytes = JSON.stringify(r.rows[0].x).length; }));
  }
  await Promise.all(all); ms.sort((a, b) => a - b);
  console.log(`${name}: ${rate}/s, median ${ms[ms.length >> 1].toFixed(1)} ms, 95% ${ms[Math.floor(ms.length * 0.95)].toFixed(1)} ms, max ${ms.at(-1)!.toFixed(0)} ms, reply ${bytes} bytes`);
}));
await pool.end();
