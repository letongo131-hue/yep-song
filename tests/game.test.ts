// Plays a full 50-table game. Setup: createdb song_test. Run: npm run test:game
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import pg from "pg";

// This test wipes the database it runs on, so it only accepts a local one named song_test.
const url = new URL(process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/song_test");
if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.pathname !== "/song_test")
  throw new Error("TEST_DATABASE_URL must be a local database named song_test");

const admin = new pg.Pool({ connectionString: url.href, max: 2 });
const phones = new pg.Pool({ connectionString: url.href, max: 50 });
const HOST = randomUUID();
const device: Record<number, string> = {}, token: Record<number, string> = {};
const ids: string[] = [];                       // employee ids, filled after import
const singer = (r: number) => ids[r * 7];
const WRONG = 499;

async function as(role: string, sql: string, args: unknown[] = [], uid = "") {
  const c = await phones.connect();
  try {
    await c.query("begin");
    await c.query(`set local role ${role}`);
    await c.query("select set_config('test.uid', $1, true)", [uid]);
    const r = await c.query(sql, args);
    await c.query("commit");
    return r.rows[0]?.x;
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}
const host = (sql: string, args: unknown[] = []) => as("authenticated", sql, args, HOST);
const db = (sql: string, args: unknown[] = []) => admin.query(sql, args).then((r) => r.rows);
let screenKey = ""; const display = randomUUID();
const act = async (a: string) => {
  await db("update game.state set last_action_at = '-infinity'"); // tests do not wait a second between clicks
  const [{ version }] = await db("select version from game.state");
  return host("select host_action($1,$2) x", [a, version]);
};
const ok = async (a: string) => { const r = await act(a); assert.equal(r.ok, true, a + JSON.stringify(r)); };
const submit = (t: number, e: string) => as("anon", "select submit_answer($1,$2,$3) x", [token[t], device[t], e]);
const screen = () => as("anon", "select get_screen_state($1,$2) x", [screenKey, display]);
// pretend the guessing window opened `s` seconds ago
const clock = (s: number) => db(`update game.state set starts_at = now() - make_interval(secs => $1),
  ends_at = now() - make_interval(secs => $1) + interval '90 seconds'`, [s]);
const score = async (t: number, r: number) => (await db("select * from game.scores where table_no=$1 and round_no=$2", [t, r]))[0];

before(async () => {
  await admin.query("drop schema if exists game, auth, realtime, public cascade; create schema public;");
  await admin.query(readFileSync("tests/supabase-stub.sql", "utf8"));
  await admin.query(readFileSync("supabase/migrations/0001_game.sql", "utf8"));
  await admin.query(readFileSync("supabase/migrations/0002_host_screens.sql", "utf8"));
  await admin.query(readFileSync("supabase/migrations/0003_loto.sql", "utf8")); // the song game must not notice the second game
  await admin.query(readFileSync("supabase/migrations/0004_no_prize_tables.sql", "utf8"));
  await db("insert into game.hosts values ($1)", [HOST]);
  await host("select host_import_employees($1) x", [JSON.stringify(
    Array.from({ length: 500 }, (_, i) => ({ name: i === 100 ? "Nguyễn Văn 100" : `Nguyễn Văn ${i}`, dept: "P" + (i % 9) })))]);
  for (const e of await db("select id, full_name from game.employees")) ids[+e.full_name.split(" ")[2]] = e.id;
  await host("select host_save_tables($1) x", [JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ table_no: i + 1, name: `Bàn ${i + 1}` })))]);
  for (let r = 1; r <= 5; r++)
    await host("select host_save_round($1,$2,null,$3,null,$4,$5) x", [r, `Mascot ${r}`, singer(r), `SECRET-A${r}`, `SECRET-B${r}`]);
  screenKey = (await host("select host_get_state() x")).screen_key;
  for (const t of await db("select table_no, token from game.tables")) { token[t.table_no] = t.token; device[t.table_no] = randomUUID(); }
});
after(async () => { await admin.end(); await phones.end(); });

test("outsiders cannot read tables or act as host", async () => {
  await assert.rejects(as("anon", "select 1 x from game.rounds"), /permission denied/);
  await assert.rejects(as("anon", "select host_get_state() x"), /permission denied/);
  await assert.rejects(as("anon", "select game.record_answer(1,gen_random_uuid()) x"), /permission denied/);
  await assert.rejects(as("authenticated", "select host_get_state() x", [], randomUUID()), /NOT_HOST/);
  await assert.rejects(as("anon", "select get_directory($1,$2) x", [randomUUID(), randomUUID()]), /NOT_CAPTAIN/);
});

test("before the host opens login, a QR shows only the waiting page", async () => {
  const st = await as("anon", "select get_login_status($1) x", [token[3]]);
  assert.deepEqual(st, { ok: true, open: false, table_no: 3, name: "Bàn 3", taken: false });
  assert.equal((await as("anon", "select join_table($1,$2) x", [token[3], device[3]])).error, "LOGIN_CLOSED");
  await assert.rejects(as("anon", "select get_directory($1,$2) x", [token[3], device[3]]), /NOT_CAPTAIN/);
  assert.equal((await act("start_performance")).error, "NOT_ALLOWED");
  await ok("open_login");
  assert.equal((await as("anon", "select get_login_status($1) x", [token[3]])).open, true);
});

test("the first phone owns the table; a second is refused until the host releases it", async () => {
  await Promise.all(Object.keys(token).map((t) => as("anon", "select join_table($1,$2) x", [token[+t], device[+t]])));
  const s = await screen();
  assert.equal(s.joined_count, 50); assert.ok(s.attendance.every((t: any) => t.joined && t.online));
  assert.equal((await as("anon", "select join_table($1,$2) x", [token[4], device[5]])).error, "OTHER_TABLE");
  const other = randomUUID();
  assert.equal((await as("anon", "select join_table($1,$2) x", [token[1], other])).error, "TAKEN");
  await host("select host_release_table(1) x");
  assert.equal((await as("anon", "select join_table($1,$2) x", [token[1], other])).ok, true);
  assert.equal((await submit(1, ids[1])).error, "NOT_CAPTAIN");
  device[1] = other;
});

test("two phones racing for one table: exactly one wins", async () => {
  await host("select host_release_table(9) x");
  const ids = Array.from({ length: 20 }, () => randomUUID());
  const rs = await Promise.all(ids.map((d) => as("anon", "select join_table($1,$2) x", [token[9], d])));
  assert.equal(rs.filter((r) => r.ok).length, 1);
  device[9] = ids[rs.findIndex((r) => r.ok)];
});

test("attendance: the show cannot start with a table missing, unless the host insists; silent phones go offline", async () => {
  await host("select host_release_table(12) x");
  const r = await act("start_performance");
  assert.equal(r.error, "TABLES_MISSING"); assert.deepEqual(r.missing, [12]);
  assert.equal((await screen()).attendance[11].joined, false);
  await as("anon", "select join_table($1,$2) x", [token[12], device[12]]);
  await db("update game.tables set last_seen_at = now() - interval '1 minute' where table_no = 13");
  assert.equal((await screen()).attendance[12].online, false);
  await as("anon", "select get_captain_state($1,$2) x", [token[13], device[13]]);
  assert.equal((await screen()).attendance[12].online, true);
});

test("Free plan limits: 3 live screens, secret topic, one host action a second, no message per answer", async () => {
  assert.equal((await as("anon", "select get_screen_state($1,$2) x", [randomUUID(), randomUUID()])).error, "BAD_KEY");
  const more = await Promise.all(Array.from({ length: 10 }, () => as("anon", "select get_screen_state($1,$2) x", [screenKey, randomUUID()])));
  assert.equal(more.filter((m) => m.channel).length, 2);          // plus the one already open
  assert.ok(more.every((m) => m.ok));                             // the rest still work by polling
  const ch = (await screen()).channel;
  assert.equal(await as("anon", "select may_listen($1) x", [ch]), true);
  assert.equal(await as("anon", "select may_listen('game') x"), false);
  assert.equal(await host("select host_get_screens() x"), 3);
  await assert.rejects(as("anon", "select host_get_screens() x"), /permission denied/);
  await db("update game.state set last_action_at = now()");
  const [{ version }] = await db("select version from game.state");
  assert.equal((await host("select host_action('start_performance',$1) x", [version])).error, "TOO_FAST");
});

test("round 1: closed before opening, 50 at once, one answer each, no secrets, locks on time", async () => {
  await ok("start_performance");
  assert.equal((await submit(1, singer(1))).error, "CLOSED");
  await ok("open_guessing");
  assert.equal((await submit(1, singer(1))).error, "NOT_OPEN"); // 3 s countdown
  assert.equal((await act("lock")).error, "NOT_ALLOWED");
  await clock(18);
  // table 1 wrong; tables 2-50 right
  const t0 = performance.now();
  const rs = await Promise.all(Array.from({ length: 50 }, (_, i) => submit(i + 1, i === 0 ? ids[WRONG] : singer(1))));
  console.log(`# 50 simultaneous submissions: ${Math.round(performance.now() - t0)} ms locally`);
  assert.ok(rs.every((r) => r.ok));
  const again = await submit(1, singer(1));
  assert.equal(again.repeat, true); assert.equal(again.employee_id, ids[WRONG]); // cannot change a final answer
  const s = await screen();
  assert.equal(s.submitted.length, 50); assert.equal(s.singer, null); assert.equal(s.hint1, null);
  assert.ok(!JSON.stringify(s).includes("SECRET"));
  assert.ok(!JSON.stringify(await as("anon", "select get_captain_state($1,$2) x", [token[2], device[2]])).includes("SECRET"));
  await db("delete from realtime.messages");
  await ok("lock");
  assert.equal((await db("select count(*)::int n from realtime.messages"))[0].n, 1);
  await ok("reveal");
  assert.equal((await score(1, 1)).points, 0);
  const p = (await score(2, 1)).points; assert.ok(p >= 1055 && p <= 1060, String(p));
  assert.equal((await screen()).singer.name, "Nguyễn Văn 7");
});

test("undo and repeat reveal gives the same score; stale clicks are ignored", async () => {
  const a = (await score(2, 1)).points;
  await ok("leaderboard"); await ok("undo_reveal"); await ok("reveal");
  assert.equal((await score(2, 1)).points, a);
  assert.equal((await host("select host_action('leaderboard', 1) x")).error, "STALE");
  await ok("leaderboard");
});

test("rounds 2-5: hints, streaks, late answers, comeback", async () => {
  for (let r = 2; r <= 5; r++) {
    await ok("start_performance"); await ok("open_guessing"); await clock(18);
    await submit(1, singer(r));                              // table 1: quick, no hint
    await clock(45);
    await ok("show_hint");
    assert.ok((await screen()).hint1.startsWith("SECRET-A"));
    assert.equal((await screen()).hint2, null);
    if (r === 2) { await submit(4, singer(r)); }             // within 1 s of the hint: still counts as no hint
    await db("update game.state set hint1_at = hint1_at - interval '5 seconds'");
    await submit(2, singer(r));                              // table 2: half time, one hint
    await ok("show_hint");
    assert.equal((await act("show_hint")).error, "NOT_ALLOWED");
    if (r === 3) {
      await clock(90.5); assert.equal((await submit(5, singer(r))).ok, true);   // network grace, 0 speed
      await clock(92);   assert.equal((await submit(6, singer(r))).error, "CLOSED");
    }
    await clock(92);
    if (r === 4) {
      await ok("restart_round"); await ok("open_guessing"); await clock(18); await submit(1, singer(r));
      await clock(45); await ok("show_hint"); await db("update game.state set hint1_at = hint1_at - interval '5 seconds'");
      await submit(2, singer(r)); await clock(92);
    }
    await ok("lock"); await ok("reveal");
    if (r === 2) assert.equal((await score(4, 2)).base, 500);
    if (r === 3) assert.equal((await score(5, 3)).speed, 0);
    if (r < 5) await ok("leaderboard");
  }
  assert.deepEqual((await db("select streak, bonus from game.scores where table_no=1 order by round_no")).map((x) => [x.streak, x.bonus]),
    [[0, 0], [1, 0], [2, 100], [3, 200], [4, 300]]);
  assert.deepEqual((await db("select streak, bonus from game.scores where table_no=2 order by round_no")).map((x) => [x.streak, x.bonus]),
    [[1, 0], [2, 100], [3, 200], [4, 300], [5, 300]]);
  const [t1] = await db("select sum(points)::int s from game.scores where table_no=1");
  assert.ok(Math.abs(t1.s - 4840) <= 6, `comeback table scored ${t1.s}`);
});

test("finale stays off phones until finished; reset clears the rehearsal", async () => {
  await ok("finale");
  const cap = () => as("anon", "select get_captain_state($1,$2) x", [token[2], device[2]]);
  assert.equal((await cap()).standing, null);
  const st = (await screen()).standings;
  assert.equal(st.length, 50); assert.ok(st[0].total >= st[1].total); assert.ok(st[0].prev_rank);
  await ok("finish");
  assert.ok((await cap()).standing.rank >= 1);
  // names are gone, results are not
  for (const t of ["employees", "answers", "rounds"])
    assert.equal((await db(`select count(*)::int n from game.${t}`))[0].n, 0, t);
  assert.deepEqual(await as("anon", "select get_directory($1,$2) x", [token[2], device[2]]), []);
  const after = await screen();
  assert.deepEqual(after.standings.map((x: any) => [x.table_no, x.total]), st.map((x: any) => [x.table_no, x.total]));
  assert.ok(!JSON.stringify(after).includes("Nguyễn"));
  await assert.rejects(host("select host_import_employees('[]') x"), /GAME_RUNNING/);
  await assert.rejects(host("select host_reset('no') x"), /CONFIRM/);
  await host("select host_reset('RESET') x");
  const s = await screen();
  assert.equal(s.phase, "waiting"); assert.equal(s.joined_count, 0);
});

test("names: departments only for shared names, duplicates refused, forgotten games cleaned up", async () => {
  const load = (rows: object[]) => host("select host_import_employees($1) x", [JSON.stringify(rows)]);
  await assert.rejects(load([{ name: "An", dept: "A" }, { name: " An ", dept: "A" }]), /DUPLICATE_PERSON: An \(A\)/);
  assert.equal(await load([{ name: "Lê An", dept: "A" }, { name: "Lê An", dept: "B" }, { name: "Lê Bình", dept: "A" }]), 3);
  await ok("open_login");
  await as("anon", "select join_table($1,$2) x", [token[2], device[2]]);
  const list = await as("anon", "select get_directory($1,$2) x", [token[2], device[2]]);
  assert.deepEqual(list.map((p: any) => [p.name, p.dept]).sort(), [["Lê An", "A"], ["Lê An", "B"], ["Lê Bình", null]].sort());
  const id = list[0].id;
  await host("select host_save_round(5,'M',null,$1,null,'a','b') x", [id]);
  await assert.rejects(load([{ name: "Khác", dept: "" }]), /SINGER_MISSING/);
  await as("anon", "select housekeeping() x");
  assert.equal((await db("select count(*)::int n from game.employees"))[0].n, 3);       // not over yet: kept
  await db("update game.state set phase='finale', round_no=5, last_action_at = now() - interval '13 hours'");
  await as("anon", "select housekeeping() x");
  assert.equal((await db("select count(*)::int n from game.employees"))[0].n, 0);
  await assert.rejects(as("anon", "select host_purge_people('DELETE') x"), /permission denied/);
});
