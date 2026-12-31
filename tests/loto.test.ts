// Lô tô rules on a real database. Setup: createdb song_test. Run: npm run test:loto
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import pg from "pg";

const url = new URL(process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/song_test");
if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.pathname !== "/song_test") throw new Error("local song_test only");
const pool = new pg.Pool({ connectionString: url.href, max: 52 });
const HOST = randomUUID(), read = (f: string) => readFileSync(f, "utf8");
const { tickets, max: MAX, mode }: { tickets: { ticket: number; blocks: number[][][] }[]; max: number; mode: string } = JSON.parse(read("src/loto/tickets.json"));
const rows = tickets.flatMap((t) => t.blocks.flat().map((numbers, i) => ({ table_no: t.ticket, ticket: t.ticket, row_no: i + 1, numbers })));
// The real list is private (data/no-prize.json). Without it any five tables do, but then ties are possible.
const real = existsSync("data/no-prize.json"), noPrize: number[] = real ? JSON.parse(read("data/no-prize.json")) : [6, 7, 8, 9, 10];
const token: Record<number, string> = {}, device: Record<number, string> = {};

async function as(role: string, sql: string, args: unknown[] = [], uid = "") {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query(`set local role ${role}`);
    await c.query("select set_config('test.uid', $1, true)", [uid]);
    const r = await c.query(sql, args);
    await c.query("commit");
    return r.rows[0]?.x;
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}
const db = (sql: string, args: unknown[] = []) => pool.query(sql, args).then((r) => r.rows);
const calm = () => db("update game.state set last_action_at = '-infinity'"); // tests do not wait a second between clicks
const host = async (call: string, args: unknown[] = []) => { await calm(); return as("authenticated", `select ${call} x`, args, HOST); };
const version = async () => (await db("select version from game.loto"))[0].version;
const loto = async (what: string) => host(`host_loto_${what}($1)`, [await version()]);
const call = async (n: number) => host("host_loto_call($1,$2)", [n, await version()]);
const act = async (a: string) => { const [{ version: v }] = await db("select version from game.state"); const r = await host("host_action($1,$2)", [a, v]); assert.equal(r.ok, true, a + JSON.stringify(r)); };
const phone = (t: number) => as("anon", "select get_captain_state($1,$2) x", [token[t], device[t]]);
const shuffle = () => { const a = Array.from({ length: MAX }, (_, i) => i + 1); for (let i = MAX - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const fresh = async () => { await host("host_loto_reset('RESET')"); assert.equal((await loto("start")).ok, true); };
const song = async () => { const s = await db("select (select jsonb_agg(s) from game.scores s) scores, (select count(*) from game.employees) people, (select jsonb_agg(device_id order by table_no) from game.tables) devices, (select phase from game.state) phase, (select round_no from game.state) round"); return JSON.stringify(s); };

before(async () => {
  await pool.query("drop schema if exists game, auth, realtime, public cascade; create schema public;");
  for (const f of ["tests/supabase-stub.sql", "supabase/migrations/0001_game.sql", "supabase/migrations/0002_host_screens.sql"]) await pool.query(read(f));
  await db("insert into game.hosts values ($1)", [HOST]);
  await host("host_import_employees($1)", [JSON.stringify(Array.from({ length: 60 }, (_, i) => ({ name: `Người ${i}`, dept: "A" })))]);
  await host("host_save_tables($1)", [JSON.stringify(tickets.slice(0, 52).map((t) => ({ table_no: t.ticket, name: `Bàn ${t.ticket}` })))]);
  const people = await host("host_get_directory()");
  for (let r = 1; r <= 5; r++) await host("host_save_round($1,'M',null,$2,null,'a','b')", [r, people[r].id]);
  for (const t of await db("select table_no, token from game.tables")) { token[t.table_no] = t.token; device[t.table_no] = randomUUID(); }
});
after(() => pool.end());

test("the update and the rollback leave a running song game as it was", async () => {
  await act("open_login");
  for (let t = 1; t <= 52; t++) assert.equal((await as("anon", "select join_table($1,$2) x", [token[t], device[t]])).ok, true);
  await act("start_performance");
  const before = await phone(3), was = await song();
  await pool.query(read("supabase/migrations/0003_loto.sql"));
  const strip = ({ server_now, version, ...x }: Record<string, unknown>) => x;
  const { active_game, ended, loto: l, loto_next: _, ...same } = await phone(3);
  assert.deepEqual([active_game, ended, l], ["song", false, null]);
  assert.deepEqual(strip(same), strip(before));
  await pool.query(read("supabase/rollback_0003.sql"));
  assert.deepEqual(strip(await phone(3)), strip(before));
  assert.equal((await host("host_get_state()")).screen.active_game, undefined);
  await assert.rejects(as("anon", "select host_get_state() x"), /permission denied/);
  assert.equal(await song(), was);
  await pool.query(read("supabase/migrations/0003_loto.sql"));
  assert.equal(await song(), was);
  // the second update: two backup tables, switched off, and five tables without prizes
  const count = async () => (await db("select count(*)::int n, count(*) filter (where competing)::int o, count(*) filter (where not prize)::int p from game.tables"))[0];
  const up = `${read("supabase/migrations/0004_no_prize_tables.sql")}; update game.tables set prize = false where table_no in (${noPrize});`, names = async () => (await db("select count(*)::int n from game.employees"))[0].n;
  await pool.query(up);
  assert.deepEqual(await count(), { n: 54, o: 52, p: 5 });
  assert.deepEqual(strip((({ active_game, ended, loto, loto_next, points, ...x }) => x)(await phone(3))), strip(before));
  await pool.query(read("supabase/rollback_0004.sql"));
  assert.equal((await host("host_get_state()")).unranked, undefined);
  await assert.rejects(as("anon", "select host_get_state() x"), /permission denied/);
  await pool.query(up);
  assert.deepEqual(await count(), { n: 54, o: 52, p: 5 });
  assert.equal(await names(), 60);
  for (const t of await db("select table_no, token from game.tables where table_no > 52")) { token[t.table_no] = t.token; device[t.table_no] = randomUUID(); assert.equal((await as("anon", "select join_table($1,$2) x", [t.token, device[t.table_no]])).ok, true); }
});

test("only the host can act, and nobody can read the tables", async () => {
  for (const f of ["host_set_game('loto')", "host_end_event(true)", "host_loto_load('[]',50)", "host_loto_allow(1,1)", "host_set_table_on(1,true)", "host_loto_start(1)", "host_loto_call(1,1)", "host_loto_undo(1)", "host_loto_continue(1)", "host_loto_close(1)", "host_loto_reset('RESET')", "host_loto_state()"]) {
    await assert.rejects(as("anon", `select ${f} x`), /permission denied/, f);
    await assert.rejects(as("authenticated", `select ${f} x`, [], randomUUID()), /NOT_HOST/, f);
  }
  for (const t of ["event", "loto", "loto_tickets", "loto_calls", "loto_wins"]) await assert.rejects(as("anon", `select 1 x from game.${t}`), /permission denied/);
  await assert.rejects(as("anon", "select game.get_captain_state($1,$2) x", [token[1], device[1]]), /permission denied/);
  assert.equal((await as("anon", "select get_captain_state($1,$2) x", [token[1], device[2]])).error, "NOT_CAPTAIN");
});

test("only the full official set of tickets is accepted", async () => {
  assert.equal((await host("host_set_game('loto')")).ok, true);
  assert.equal((await loto("start")).error, "TICKETS_MISSING");
  await assert.rejects(host("host_loto_load($1,$2)", [JSON.stringify(rows.slice(1)), MAX]), /BAD_TICKETS/);
  await assert.rejects(host("host_loto_load($1,$2)", [JSON.stringify(rows.map((r, i) => (i ? r : { ...r, numbers: [1, 1, 2, 3, 4] }))), MAX]), /BAD_TICKETS/);
  assert.equal((await host("host_loto_load($1,$2)", [JSON.stringify(rows), MAX])).ok, true);
  const p = await phone(12);
  assert.deepEqual(p.loto.rows, tickets[11].blocks.flat());
  assert.equal(p.loto.phase, "ready");
});

test("a wrong, repeated, early or too quick number is refused", async () => {
  assert.equal((await call(5)).error, "NOT_ALLOWED");
  assert.equal((await loto("start")).ok, true);
  assert.equal((await call(0)).error, "BAD_NUMBER");
  assert.equal((await call(MAX + 1)).error, "BAD_NUMBER");
  assert.equal((await call(5)).ok, true);
  assert.equal((await as("authenticated", "select host_loto_call(6,$1) x", [await version()], HOST)).error, "TOO_FAST");
  assert.equal((await call(5)).error, "ALREADY_CALLED");
  assert.equal((await host("host_loto_call(6,1)")).error, "STALE");
  assert.deepEqual((await phone(1)).loto.calls, [5]);
  assert.equal((await host("host_loto_load($1,$2)", [JSON.stringify(rows), MAX])).error, "NOT_ALLOWED");
});

test("the number that fills a row shows the winner at once, whatever the phone did", async () => {
  await fresh();
  const row = tickets[11].blocks[0][0];                       // table 12, row 1
  for (const n of row.slice(0, 4)) assert.equal((await call(n)).phase, "playing");
  assert.ok((await host("host_get_state()")).screen.loto.near >= 1);
  const r = await call(row[4]);
  assert.equal(r.phase, "won");
  assert.deepEqual(r.winners.map((w: { table_no: number; row_no: number; numbers: number[] }) => [w.table_no, w.row_no, w.numbers]), [[12, 1, row]]);
  assert.deepEqual((await phone(30)).loto.winners[0].name, "Bàn 12");
  const next = Array.from({ length: MAX }, (_, i) => i + 1).find((n) => !row.includes(n))!;
  assert.equal((await call(next)).error, "NOT_ALLOWED");      // no more numbers until the host decides
  // typed wrong: the number and its winner go
  const u = await loto("undo");
  assert.deepEqual([u.phase, u.winners.length, u.calls.length], ["playing", 0, 4]);
  assert.equal((await call(row[4])).phase, "won");
  // play on: the same table never wins twice
  assert.equal((await loto("continue")).phase, "playing");
  let s = await loto("undo"); assert.equal(s.winners.length, 0);
  s = await call(row[4]); await loto("continue");
  const seen = new Set([12]); let last = s;
  for (const n of shuffle()) {
    if (last.calls.includes(n)) continue;
    last = await call(n);
    if (last.phase !== "won") continue;
    for (const w of last.winners.filter((w: { seq: number }) => w.seq === last.calls.length)) { assert.ok(!seen.has(w.table_no)); seen.add(w.table_no); }
    if (last.calls.length < MAX) last = await loto("continue");
  }
  assert.equal(seen.size, 47);                                 // never a table without prizes, or a backup that is off
  assert.ok([...seen].every((t) => t <= 52 && !noPrize.includes(t)));
  // ending, and reopening after a slip
  assert.equal((await loto("close")).phase, "closed");
  assert.equal((await loto("continue")).phase, "playing");
  // reset clears this game only
  const was = await song(), run = last.run, z = await host("host_loto_reset('RESET')");
  assert.deepEqual([z.phase, z.calls.length, z.winners.length, z.run], ["ready", 0, 0, run + 1]);
  assert.equal(await song(), was);
});

test("1,000 random games: always the right first winner, and only one with the single-winner set", { timeout: 600_000 }, async () => {
  // the same statements as the API, inside the database for speed
  for (const t of [53, 54]) await host("host_set_table_on($1,true)", [t]);
  const all = rows.filter((r) => !noPrize.includes(r.table_no)).map((r) => ({ t: r.table_no, s: new Set(r.numbers) }));
  await db(`create function public.test_game(p int[]) returns jsonb language plpgsql as $f$
    declare r jsonb; n int;
    begin
      update game.state set last_action_at='-infinity'; perform public.host_loto_reset('RESET');
      update game.state set last_action_at='-infinity'; perform public.host_loto_start((select version from game.loto));
      foreach n in array p loop
        update game.state set last_action_at='-infinity';
        r := public.host_loto_call(n, (select version from game.loto));
        if r->>'phase' = 'won' then return r; end if;
      end loop;
      return r;
    end $f$`);
  const game = async () => {
    const draw = shuffle(), c = await pool.connect();
    try {
      await c.query("select set_config('test.uid', $1, false)", [HOST]);
      const r = (await c.query("select public.test_game($1) x", [draw])).rows[0].x;
      if (mode === "single" && real) assert.equal(r.winners.length, 1);
      const called = new Set<number>(); let who: number[] = [];
      for (const n of draw) { called.add(n); who = all.filter((x) => [...x.s].every((k) => called.has(k))).map((x) => x.t); if (who.length) break; }
      assert.deepEqual([r.winners.map((w: { table_no: number }) => w.table_no), r.calls.length], [[...new Set(who)].sort((x, y) => x - y), called.size]);
    } finally { await c.query("select set_config('test.uid','',false)"); c.release(); }
  };
  for (let i = 0; i < 1000; i++) await game();
  await db("drop function public.test_game(int[])");
});

test("tables filled by the same number win together", async () => {
  // Remove the row that would win first from a clashing pair, to reach a tie that the real set never allows.
  let pair: [typeof rows[0], typeof rows[0], number] | null = null;
  const can = rows.filter((r) => !noPrize.includes(r.table_no));
  for (const a of can) { for (const b of can) { const x = a.table_no < b.table_no ? a.numbers.find((n) => b.numbers.includes(n)) : undefined; if (x) { pair = [a, b, x]; break; } } if (pair) break; }
  const [a, b, x] = pair!;
  await host("host_loto_reset('RESET')");
  await db("create table public.keep as select * from game.loto_tickets");
  await db("update game.loto_tickets set numbers = '{0,0,0,0,0}' where not (table_no=$1 and row_no=$2) and not (table_no=$3 and row_no=$4)", [a.table_no, a.row_no, b.table_no, b.row_no]);
  await loto("start");
  let r; for (const n of new Set([...a.numbers, ...b.numbers].filter((n) => n !== x))) r = await call(n);
  assert.equal(r.phase, "playing");
  r = await call(x);
  assert.deepEqual(r.winners.map((w: { table_no: number }) => w.table_no), [a.table_no, b.table_no]);
  await host("host_loto_reset('RESET')");
  await db("delete from game.loto_tickets"); await db("insert into game.loto_tickets select * from public.keep"); await db("drop table public.keep");
});

test("50 host pages pressing at once enter one number", async () => {
  await fresh(); await calm();
  const v = await version();
  const all = await Promise.all(Array.from({ length: 50 }, (_, i) => as("authenticated", "select host_loto_call($1,$2) x", [i + 1, v], HOST)));
  assert.equal(all.filter((r) => r.ok).length, 1);
  assert.equal((await phone(1)).loto.calls.length, 1);
});

test("Lô tô first, then the song game, then back in the middle: nothing is lost and no phone logs in again", async () => {
  await host("host_loto_reset('RESET')"); await host("host_set_game('song')");
  await as("authenticated", "select host_reset('RESET', true) x", [], HOST);
  for (const t of [53, 54]) await host("host_set_table_on($1,false)", [t]);   // empty backups never hold up the start
  await act("open_login");
  for (let t = 1; t <= 52; t++) assert.equal((await as("anon", "select join_table($1,$2) x", [token[t], device[t]])).ok, true);
  await host("host_set_game('loto')"); await fresh();
  for (const n of tickets[4].blocks[1][1]) await call(n);
  await loto("close");
  const people = (await db("select count(*)::int n from game.employees"))[0].n;
  assert.equal(people, 60);
  await host("host_set_game('song')");
  const singer = async () => (await db("select r.singer_id from game.rounds r join game.state s using (round_no)"))[0].singer_id;
  for (let r = 1; r <= 5; r++) {
    await act("start_performance");
    if (r === 2) { await host("host_set_game('loto')"); assert.equal((await phone(1)).active_game, "loto"); await host("host_set_game('song')"); assert.equal((await phone(1)).phase, "performing"); }
    await act("open_guessing");
    assert.equal((await host("host_set_game('loto')")).error, "ROUND_OPEN");
    await db("update game.state set starts_at = now() - interval '10 seconds', ends_at = now() + interval '80 seconds'");
    const who = await singer();
    const sent = await Promise.all(Array.from({ length: 52 }, (_, i) => as("anon", "select submit_answer($1,$2,$3) x", [token[i + 1], device[i + 1], who])));
    assert.ok(sent.every((x) => x.ok));
    await act("lock");
    assert.equal((await host("host_set_game('loto')")).error, "ROUND_OPEN");
    await act("reveal");
    if (r === 3) { const was = await song(); await host("host_set_game('loto')"); await fresh(); await call(7); await host("host_loto_reset('RESET')"); await host("host_set_game('song')"); assert.equal(await song(), was); }
    await act(r < 5 ? "leaderboard" : "finale");
  }
  // tables without prizes had every answer right, and still hold no place anywhere on the big screen
  const st = await host("host_get_state()");
  assert.ok(st.screen.standings.length === 47 && st.screen.standings.every((x: { table_no: number }) => !noPrize.includes(x.table_no)));
  assert.deepEqual(st.screen.standings.map((x: { rank: number }) => x.rank), Array.from({ length: 47 }, (_, i) => i + 1));
  assert.deepEqual(st.unranked.map((x: { table_no: number }) => x.table_no), noPrize);
  assert.ok(st.unranked.every((x: { total: number }) => x.total > 0));
  await act("finish");
  for (let t = 1; t <= 52; t++) { const p = await phone(t); assert.equal(p.phase, "finished"); assert.equal(p.ended, false); if (noPrize.includes(t)) { assert.equal(p.standing, null); assert.ok(p.points > 0); } else { assert.ok(p.standing.total > 0); assert.equal(p.points, null); } }
  // and Lô tô still works after the names are gone
  await host("host_set_game('loto')"); await fresh();
  for (let t = 1; t <= 52; t++) assert.equal((await phone(t)).loto.rows.length, 9);
});

test("ending the event tells phones, and opening it again frees every table", async () => {
  assert.equal((await host("host_end_event(true)")).ended, true);
  assert.equal((await phone(9)).ended, true);
  assert.equal((await host("host_end_event(false)")).ended, false);
  assert.equal((await phone(9)).error, "NOT_CAPTAIN");
  assert.equal((await as("anon", "select join_table($1,$2) x", [token[9], randomUUID()])).ok, true);
});

test("a table without prizes wins only if the host says so, and nobody else is told", async () => {
  await as("authenticated", "select host_reset('RESET', true) x", [], HOST);
  await act("open_login");
  const [A, C] = noPrize;
  for (const t of [A, C, 20]) await as("anon", "select join_table($1,$2) x", [token[t], device[t]]);
  await host("host_set_game('loto')");
  // a row of one such table that fills before any prize table's row
  const can = rows.filter((r) => !noPrize.includes(r.table_no));
  const row = rows.filter((r) => r.table_no === C).map((r) => r.numbers).find((r) => !can.some((c) => c.numbers.every((n) => r.includes(n))))!;
  await fresh();
  let r; for (const n of row) r = await call(n);
  assert.deepEqual([r.phase, r.winners.length], ["playing", 0]);
  for (const t of [C, 20]) { const p = await phone(t); assert.deepEqual([p.loto.phase, p.loto.winners.length], ["playing", 0]); assert.ok(!/prize|private|unranked/.test(JSON.stringify(p))); }
  const s = await host("host_get_state()");
  assert.ok(!/prize|private/.test(JSON.stringify(s.screen)));
  assert.deepEqual(s.loto_private.map((w: { table_no: number; numbers: number[] }) => [w.table_no, w.numbers]), [[C, row]]);
  // ignored: play goes on as if nothing happened
  const more = Array.from({ length: MAX }, (_, i) => i + 1).find((n) => !row.includes(n) && !can.some((c) => c.numbers.includes(n) && c.numbers.every((k) => k === n || row.includes(k))))!;
  assert.equal((await call(more)).phase, "playing");
  assert.equal((await host("host_loto_allow($2,$1)", [await version(), A])).error, "NOT_ALLOWED");   // no full row
  assert.equal((await host("host_loto_allow(20,$1)", [await version()])).error, "NOT_ALLOWED");
  const w = await host("host_loto_allow($2,$1)", [await version(), C]);
  assert.deepEqual([w.phase, w.winners[0].table_no, w.winners[0].seq], ["won", C, 6]);
  assert.equal((await phone(20)).loto.winners[0].name, `Bàn ${C}`);
  assert.equal((await host("host_get_state()")).loto_private.length, 0);
  assert.equal((await loto("continue")).phase, "playing");
});
