// 50 simulated captains play five rounds against a SECOND Supabase project (or the local server). It wipes that project's game.
//   LOAD_URL=https://xxx.supabase.co LOAD_KEY=sb_publishable_... LOAD_EMAIL=... LOAD_PASSWORD=... LOAD_WIPE=yes npm run test:e2e-load
// Add LOAD_REALTIME=off for polling only. Without LOAD_URL it uses npm run dev:server.
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { fakeEmployees } from "../src/host/demo-data.ts";

const url = process.env.LOAD_URL ?? "http://localhost:54329", key = process.env.LOAD_KEY ?? "local";
const local = new URL(url).hostname === "localhost", realtime = process.env.LOAD_REALTIME !== "off";
if (!local && process.env.LOAD_WIPE !== "yes") throw new Error("This deletes the game data in the target project. Set LOAD_WIPE=yes if it is the test project.");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const make = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const host = make();
const login = await host.auth.signInWithPassword({ email: process.env.LOAD_EMAIL ?? "host@local.test", password: process.env.LOAD_PASSWORD ?? "song" });
if (login.error) throw login.error;

const times: number[] = [], pops: number[] = [];
let failed = 0, sockets = 0;
async function call(client: ReturnType<typeof make>, fn: string, args: object = {}, timed = true): Promise<any> {
  const t0 = performance.now();
  const { data, error } = await client.rpc(fn, args);
  if (timed) times.push(performance.now() - t0);
  if (error) { failed++; throw new Error(`${fn}: ${error.message}`); }
  return data;
}
const state = () => call(host, "host_get_state", {}, false);
async function act(action: string) {
  for (;;) {
    const r = await call(host, "host_action", { p_action: action, p_version: (await state()).screen.version }, false);
    if (r.ok) return;
    if (r.error !== "TOO_FAST" && r.error !== "STALE") throw new Error(action + JSON.stringify(r));
    await sleep(300);
  }
}

await call(host, "host_reset", { p_confirm: "RESET" }, false);
await call(host, "host_import_employees", { p_rows: fakeEmployees(500) }, false).catch(async () => {
  await call(host, "host_purge_people", { p_confirm: "DELETE" }, false);
  await call(host, "host_import_employees", { p_rows: fakeEmployees(500) }, false);
});
failed = 0;
await call(host, "host_save_tables", { p_rows: Array.from({ length: 50 }, (_, i) => ({ table_no: i + 1, name: `Bàn ${i + 1}` })) }, false);
const people = await call(host, "host_get_directory", {}, false);
for (let r = 1; r <= 5; r++) await call(host, "host_save_round", { p_round: r, p_mascot: `Thử ${r}`, p_mascot_url: null, p_singer: people[r * 20].id, p_photo_url: null, p_hint1: "Gợi ý thử 1", p_hint2: "Gợi ý thử 2" }, false);
const first = await state();
await act("open_login");

let running = true;
const captains = first.tables.map((t: any) => {
  const client = make(), id = { p_token: t.token, p_device: randomUUID() };
  const c = { no: t.table_no, client, id, state: null as any, live: false, channel: null as any };
  const refresh = async () => { try { c.state = await call(client, "get_captain_state", id); } catch { /* counted */ } };
  const loop = async () => { while (running) { await refresh(); await sleep(c.live ? 4000 : c.state?.phase === "guessing" ? 1000 : 5000); } };
  return Object.assign(c, { refresh, loop });
});
await Promise.all(captains.map(async (c: any) => {
  await sleep(Math.random() * 3000);
  const j = await call(c.client, "join_table", c.id);
  if (!j.ok) throw new Error(`join ${c.no}: ${j.error}`);
  await call(c.client, "get_directory", c.id);
  await c.refresh();
  if (realtime) c.channel = c.client.channel(c.state.channel, { config: { private: true } }).on("broadcast", { event: "poke" }, () => setTimeout(c.refresh, Math.random() * 150))
    .subscribe((s: string) => { if (s === "SUBSCRIBED") sockets++; c.live = s === "SUBSCRIBED"; });
  void c.loop();
}));
// The audience screen polls every second and notes when each answer first shows.
const screenClient = make(), screenId = { p_key: first.screen_key, p_device: randomUUID() };
const sent = new Map<string, number>();
void (async () => { while (running) {
  try { const s = await call(screenClient, "get_screen_state", screenId); for (const t of s.submitted) { const k = `${s.round_no}/${t.table_no}`, at = sent.get(k); if (at) { pops.push(performance.now() - at); sent.delete(k); } } } catch { /* counted */ }
  await sleep(1000);
} })();
await sleep(2000);
console.log(`${captains.length} captains in, ${sockets} live sockets`);

let lost = 0;
for (let r = 1; r <= 5; r++) {
  await act("start_performance"); await act("open_guessing");
  await sleep(3600);
  await Promise.all(captains.map(async (c: any) => {
    await sleep(Math.random() * 1000);                          // everyone inside one second
    const a = await call(c.client, "submit_answer", { ...c.id, p_employee: people[(c.no * 7 + r) % 10 < 6 ? r * 20 : c.no].id }).catch(() => null);
    if (a?.ok) sent.set(`${r}/${c.no}`, performance.now()); else lost++;
  }));
  await sleep(1500);
  const n = (await state()).screen.submitted.length;
  if (n !== 50) lost += 50 - n;
  await act("lock"); await act("reveal"); await act(r < 5 ? "leaderboard" : "finale");
  console.log(`round ${r}: ${n}/50 answers`);
}
running = false;
const p95 = (x: number[]) => [...x].sort((a, b) => a - b)[Math.floor(x.length * 0.95)] ?? NaN;
const result = { lost, failed, replies: times.length, "95% of replies (ms)": Math.round(p95(times)), "slowest pop-up (ms)": Math.round(Math.max(...pops)), sockets };
console.log(result);
await call(host, "host_reset", { p_confirm: "RESET" }, false);
const pass = lost === 0 && failed === 0 && p95(times) < 500 && Math.max(...pops) < 1500 && (!realtime || sockets === 50);
console.log(pass ? "PASS" : "FAIL");
process.exit(pass ? 0 : 1);
