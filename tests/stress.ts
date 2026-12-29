// Plays full games with 50 simulated phones, screens, hosts and a crowd, and makes things go wrong on purpose.
//   npm run test:stress                      against npm run dev:server
//   STRESS_LIVE=yes npm run test:stress      against the live site. LOAD_EMAIL and LOAD_PASSWORD add the full games.
// On the live site it uses the demo's made-up people. It stops without changing anything if it finds a real
// employee list, a game in progress or phones already logged in. STRESS_KEEP_DEMO=yes leaves the demo ready to play.
import { randomUUID as uuid } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { demoPeople, demoRounds, demoTables, isDemo } from "../src/host/demo-data.ts";

const live = process.env.STRESS_LIVE === "yes", CROWD = Number(process.env.STRESS_CROWD ?? 300);
const env = live ? Object.fromEntries(readFileSync(".env.production", "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])) : {};
const url: string = env.VITE_SUPABASE_URL ?? "http://localhost:54329", key: string = env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "local";
const email = process.env.LOAD_EMAIL || (live ? "" : "host@local.test"), password = process.env.LOAD_PASSWORD || (live ? "" : "song");
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)));
const pct = (x: number[], p: number) => [...x].sort((a, b) => a - b)[Math.min(x.length - 1, Math.floor(x.length * p))] ?? NaN;
const line = (x: number[]) => `half under ${Math.round(pct(x, 0.5))} ms, 95% under ${Math.round(pct(x, 0.95))} ms, slowest ${Math.round(pct(x, 1))} ms`;

const problems: string[] = [];
const check = (ok: boolean, what: string) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) problems.push(what); };

// ---------- calls, timed like a phone's: 6 s and then it counts as lost ----------
type Tally = { ms: number[]; lost: number; codes: Map<string, number> };
const tallies = new Map<string, Tally>();
let part = "", jwt = "";
async function rpc(fn: string, args: object, as = ""): Promise<any> {
  const name = `${part}: ${fn}`, t = tallies.get(name) ?? { ms: [], lost: 0, codes: new Map() };
  tallies.set(name, t);
  const t0 = performance.now();
  try {
    const r = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: "POST", signal: AbortSignal.timeout(6000), body: JSON.stringify(args),
      headers: { apikey: key, "content-type": "application/json", ...(as ? { authorization: `Bearer ${as}` } : {}) } });
    const text = await r.text(), body = text ? JSON.parse(text) : null; // a function without a result answers with an empty page
    if (!r.ok) throw new Error(`HTTP ${r.status} ${body?.message ?? ""}`);
    t.ms.push(performance.now() - t0);
    return body;
  } catch (e: any) {
    const why = e.name === "TimeoutError" ? "no reply in 6 s" : e.message === "fetch failed" ? `network ${e.cause?.code ?? ""}` : e.message;
    t.lost++; t.codes.set(why, (t.codes.get(why) ?? 0) + 1);
    throw e;
  }
}
const quiet = (fn: string, args: object) => rpc(fn, args).catch(() => null);

// ---------- 1. people scanning QR codes, no login needed ----------
async function crowds() {
  for (const n of [70, 150, 300, 500]) {
    part = `${n} phones scan within 5 s`;
    await Promise.all(Array.from({ length: n }, async () => { await sleep(Math.random() * 5000); await quiet("get_login_status", { p_token: uuid() }); }));
    const t = tallies.get(`${part}: get_login_status`)!;
    console.log(`${part}: ${line(t.ms)}, ${t.lost} lost`);
    check(t.lost === 0, `${n} phones: every scan got a reply`);
  }
  if (!live) return;
  const site = "https://letongo131-hue.github.io/yep-song/", html = await (await fetch(site)).text();
  const files = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)].map((m) => m[1]);
  const ms: number[] = []; let bad = 0;
  await Promise.all(Array.from({ length: 150 }, async () => {
    await sleep(Math.random() * 5000);
    const t0 = performance.now();
    try { for (const r of await Promise.all(["", ...files].map((f) => fetch(site + f)))) { if (!r.ok) bad++; await r.arrayBuffer(); } ms.push(performance.now() - t0); } catch { bad++; }
  }));
  console.log(`150 phones open the page within 5 s: ${line(ms)}`);
  check(bad === 0, "150 phones: every page opened");
}

// ---------- 2. a simulated phone, with the same timing rules as src/lib/live.ts ----------
let running = true;
class Phone {
  id: { p_token: string; p_device: string };
  state: any = null; joined = false; socket: SupabaseClient | null = null; names = 0;
  seen = new Map<number, number>(); // version -> when this phone first knew
  constructor(public no: number, token: string) { this.id = { p_token: token, p_device: uuid() }; }
  async refresh() {
    const s = await quiet("get_captain_state", this.id);
    if (s?.ok && (!this.state || s.server_now > this.state.server_now)) { this.state = s; if (!this.seen.has(s.version)) this.seen.set(s.version, performance.now()); }
  }
  async open(sockets: boolean) {
    for (let i = 0; i < 5 && !this.names; i++) this.names = (await quiet("get_directory", this.id))?.length ?? 0;
    await this.refresh();
    if (sockets) this.connect();
  }
  connect() {
    if (!this.state) return;
    const c = (this.socket = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }));
    c.channel(this.state.channel, { config: { private: true } }).on("broadcast", { event: "poke" }, () => void sleep(Math.random() * 150).then(() => this.refresh()))
      .subscribe((s) => { if (this.socket === c) this.joined = s === "SUBSCRIBED"; });
  }
  drop() { const c = this.socket; this.socket = null; this.joined = false; if (c) void c.removeAllChannels().then(() => c.realtime.disconnect()); }
  async loop() { while (running) { await sleep(this.state?.phase === "performing" ? 2000 : this.joined ? 4000 : this.state?.phase === "guessing" ? 1000 : 5000); await this.refresh(); } }
  /** Sends every second until a reply arrives, up to 1 s after time. */
  async answer(employee: string): Promise<any> {
    const end = Date.now() + Date.parse(this.state.ends_at) - Date.parse(this.state.server_now) + 1000;
    let reply: any = null, flying = 0;
    const t0 = performance.now();
    while (!reply && Date.now() < end) {
      if (flying < 3) { flying++; void quiet("submit_answer", { ...this.id, p_employee: employee }).then((r) => { flying--; reply ??= r; }); }
      for (let i = 0; i < 20 && !reply; i++) await sleep(50);
    }
    return reply && { ...reply, took: performance.now() - t0, at: performance.now() };
  }
}

async function games() {
  const host = createClient(url, key, { auth: { persistSession: false } });
  const signIn = await host.auth.signInWithPassword({ email, password });
  if (signIn.error) { check(false, `host sign-in: ${signIn.error.message}`); return; }
  jwt = signIn.data.session!.access_token;
  const ask = (fn: string, args: object = {}) => rpc(fn, args, jwt);
  part = "setting up";
  const before = await ask("host_get_state");
  if (live) {
    const why = before.employees > 0 && !isDemo(await ask("host_get_directory")) ? "there is a real employee list"
      : before.screen.phase !== "waiting" || before.screen.round_no !== 0 ? `a game is open (${before.screen.phase})`
      : before.tables.some((t: any) => t.joined) ? "phones are already logged in" : "";
    if (why) { check(false, `stopped without changing anything: ${why}`); return; }
  }
  const mine = before.employees === 0; // otherwise the demo was already there
  try {
    if (mine) await ask("host_import_employees", { p_rows: demoPeople() });
    if (before.tables.length === 0) await ask("host_save_tables", { p_rows: demoTables() });
    const people = await ask("host_get_directory");
    if (mine || before.rounds.length < 5) for (const r of demoRounds<any>(people)) await ask("host_save_round", { p_round: r.round, p_mascot: r.mascot, p_mascot_url: null, p_singer: r.singer, p_photo_url: null, p_hint1: r.hint1, p_hint2: r.hint2 });
    await play(ask, people);
  } finally {
    running = false;
    await sleep(500);
    part = "clearing up";
    await ask("host_reset", { p_confirm: "RESET" });
    if (live && mine && process.env.STRESS_KEEP_DEMO !== "yes") {
      await ask("host_purge_people", { p_confirm: "DELETE" });
      if (before.tables.length === 0) await ask("host_save_tables", { p_rows: [] });
    }
    const after = await ask("host_get_state");
    console.log(`left behind: ${after.employees} demo people, ${after.tables.length} tables, phase ${after.screen.phase}`);
  }
}

async function play(ask: (fn: string, args?: object) => Promise<any>, people: { id: string }[]) {
  const state = () => ask("host_get_state");
  const moves = new Map<number, { action: string; at: number }>(); // version -> when the host's press was confirmed
  const act = async (action: string) => {
    for (let i = 0; i < 40; i++) {
      const sent = performance.now(), r = await ask("host_action", { p_action: action, p_version: (await state()).screen.version }).catch(() => null);
      if (r?.ok) { moves.set(r.version, { action, at: sent }); return r; }
      if (r && r.error !== "TOO_FAST" && r.error !== "STALE") return r;
      await sleep(300);
    }
    throw new Error(`${action} never went through`);
  };
  const first = await state(), tables = first.tables.filter((t: any) => t.competing), N = tables.length;
  const phones: Phone[] = tables.map((t: any) => new Phone(t.table_no, t.token));

  part = "waiting crowd";
  const crowd = Promise.all(Array.from({ length: CROWD }, async (_, i) => { await sleep(Math.random() * 10_000); while (running) { await quiet("get_login_status", { p_token: tables[i % N].token }); await sleep(7000 + Math.random() * 6000); } }));
  const screenSeen = new Map<string, number>(); let picture: any = null;
  const screens = Promise.all(Array.from({ length: 4 }, async (_, i) => { const id = { p_key: first.screen_key, p_device: uuid() };
    while (running) { const s = await quiet("get_screen_state", id); if (s?.ok && i === 0) { picture = s; for (const t of s.submitted) { const k = `${s.round_no}/${t.table_no}`; if (!screenSeen.has(k)) screenSeen.set(k, performance.now()); } } await sleep(1000); } }));
  const hosts = Promise.all([0, 1].map(async () => { while (running) { await state().catch(() => {}); await sleep(1000); } }));

  part = "login";
  console.log(`\nLogin: ${N} tables, ${CROWD} people waiting on the QR page, 4 big screens, 2 host consoles`);
  check((await quiet("join_table", phones[0].id))?.error === "LOGIN_CLOSED", "nobody can log in before the host opens it");
  await act("open_login");
  const rivals = Array.from({ length: 5 }, () => ({ ...phones[0].id, p_device: uuid() }));
  const race = await Promise.all(rivals.map((r) => rpc("join_table", r)));
  check(race.filter((r) => r.ok).length === 1 && race.filter((r) => r.error === "TAKEN").length === 4, "5 phones race for one table: exactly one gets it");
  phones[0].id = rivals[race.findIndex((r) => r.ok)];
  check((await act("start_performance")).error === "TABLES_MISSING", "the show cannot start with tables missing");
  await Promise.all(phones.slice(1).map(async (p) => { await sleep(Math.random() * 3000); let r = null; for (let i = 0; i < 5 && !r; i++) r = await quiet("join_table", p.id); if (!r?.ok) check(false, `table ${p.no} could not log in: ${r?.error ?? "no reply"}`); }));
  await Promise.all(phones.map((p) => p.open(true)));
  for (const p of phones) void p.loop();
  for (let i = 0; i < 40 && phones.some((p) => !p.joined); i++) await sleep(250);
  check(phones.every((p) => p.names === people.length), "every phone has the whole name list");
  const sockets = phones.filter((p) => p.joined).length;
  check(sockets === N, `${sockets}/${N} phones have a live connection`);

  const took: number[] = [], pops: number[] = [];
  const round = async (n: number, title: string, run: (singer: string, answer: (p: Phone) => Promise<void>) => Promise<void>) => {
    part = `round ${n}`;
    console.log(`\nRound ${n}: ${title}`);
    await act("start_performance"); await sleep(6000); await act("open_guessing"); // real acts last minutes; phones need one check to notice it
    const singer = (await state()).rounds.find((r: any) => r.round_no === n).singer_id;
    for (let i = 0; i < 60 && phones.some((p) => p.state?.phase !== "guessing"); i++) await sleep(100);
    await sleep(3300);
    const right = (p: Phone) => (p.no * 7 + n * 3) % 10 < 6;
    const accepted = new Map<number, number>();
    await run(singer, async (p) => {
      const a = await p.answer(right(p) ? singer : people.find((x, i) => i >= p.no && x.id !== singer)!.id);
      if (a?.ok) { accepted.set(p.no, a.at); took.push(a.took); } else check(false, `table ${p.no} lost its answer: ${a?.error ?? "no reply"}`);
    });
    await sleep(1800);
    const s = await state();
    check(accepted.size === N && s.screen.submitted.length === N, `${s.screen.submitted.length}/${N} answers saved`);
    for (const [no, at] of accepted) pops.push(Math.max(0, (screenSeen.get(`${n}/${no}`) ?? Infinity) - at));
    await act("lock"); await act("reveal");
    const shown = (await state()).screen, want = phones.filter(right).map((p) => p.no).sort((a, b) => a - b);
    check(JSON.stringify([...shown.correct_tables].sort((a: number, b: number) => a - b)) === JSON.stringify(want), `${want.length} correct tables, exactly the right ones`);
    await sleep(700);
    await act(n < 5 ? "leaderboard" : "finale");
    await sleep(1200);
  };

  await round(1, "every table answers inside the same second", (_, answer) => Promise.all(phones.map(async (p) => { await sleep(Math.random() * 1000); await answer(p); })).then(() => {}));
  await round(2, "every phone loses its connection and reloads mid-round, with both hints shown", async (_, answer) => {
    await act("show_hint"); await act("show_hint");
    phones.forEach((p) => p.drop());
    await Promise.all(phones.map(async (p) => { p.state = null; p.names = 0; while (!p.state) await p.open(true); }));
    check(phones.every((p) => p.state.phase === "guessing" && p.state.hint1 && p.state.hint2), "every reloaded phone is back in the round and has both hints");
    await Promise.all(phones.map(async (p) => { await sleep(Math.random() * 3000); await answer(p); }));
  });
  phones.forEach((p) => p.drop());
  await round(3, "no live connections at all, and every answer is sent three times at once", async (_, answer) => {
    await Promise.all(phones.map(async (p) => { await sleep(Math.random() * 1500); await Promise.all([answer(p), answer(p), answer(p)]); }));
    const again = await Promise.all(phones.map((p) => quiet("submit_answer", { ...p.id, p_employee: people[0].id })));
    check(again.every((r) => r?.repeat === true), "a second answer never replaces the first");
  });
  phones.forEach((p) => p.connect());
  await sleep(3000);
  await round(4, "strangers send 100 fake QR codes a second and try to take over tables", async (singer, answer) => {
    let open = true;
    const flood = (async () => { const all: Promise<any>[] = []; while (open) { for (let i = 0; i < 10; i++) all.push(quiet("join_table", { p_token: uuid(), p_device: uuid() })); await sleep(100); } return Promise.all(all); })();
    const thieves = await Promise.all(phones.map((p) => quiet("submit_answer", { p_token: p.id.p_token, p_device: uuid(), p_employee: singer })));
    check(thieves.every((r) => r?.error === "NOT_CAPTAIN"), "nobody can answer for another table");
    await Promise.all(phones.map(async (p) => { await sleep(1000 + Math.random() * 5000); await answer(p); }));
    open = false;
    check((await flood).every((r) => r === null || r.error === "BAD_QR"), "no fake code got in");
  });
  await round(5, "everyone waits for the last two seconds", async (_, answer) => {
    const left = () => Date.parse(phones[0].state.ends_at) - Date.parse(phones[0].state.server_now);
    await phones[0].refresh();
    const end = performance.now() + left(), late = phones[N - 1];
    console.log(`  waiting ${Math.round(left() / 1000)} s…`);
    await Promise.all(phones.map(async (p) => { await sleep(end - performance.now() - 2000 + Math.random() * 1300); await answer(p); }));
    await sleep(end - performance.now() + 1800);
    check((await quiet("submit_answer", { ...late.id, p_employee: people[0].id }))?.repeat === true, "after time, a phone still gets its own answer back");
  });
  check(phones.every((p) => p.state.phase !== "finale" || !p.state.standing), "phones do not give away the winner in the finale");
  check((picture?.standings ?? []).length === N, "the big screen has the final ranking");

  // Round 3 is played without live connections, so its phones only find out by asking.
  const opens = [...moves].filter(([, m]) => m.action === "open_guessing").map(([v, m]) => phones.flatMap((p) => (p.seen.has(v) ? [p.seen.get(v)! - m.at] : [])));
  const withLive = opens.filter((_, i) => i !== 2).flat(), without = opens[2] ?? [];
  console.log(`\nAnswer confirmed on the phone: ${line(took)}`);
  console.log(`Answer visible on the big screen: ${line(pops)}`);
  console.log(`Round opens on the phones after the host's press: ${line(withLive)}`);
  console.log(`The same without live connections: ${line(without)}`);
  check(pct(took, 0.95) < 1500, "95% of answers are confirmed within 1.5 s");
  check(pct([...withLive, ...without], 1) < 3500, "every phone knows the round is open within 3.5 s of the host's press");
  check(pct(pops, 1) < 3500, "every answer reaches the big screen within 3.5 s");
  running = false;
  await Promise.all([crowd, screens, hosts]);
  phones.forEach((p) => p.drop());
}

const t0 = Date.now();
await crowds();
if (email && password) await games().catch((e) => check(false, `the game stopped: ${e.message}`)); else console.log("\nNo host login: the full games were skipped.");
console.log("\nEvery kind of request:");
for (const [name, t] of tallies) console.log(`  ${name}: ${t.ms.length} replies, ${line(t.ms)}${t.lost ? `, ${t.lost} lost (${[...t.codes].map(([c, n]) => `${n}x ${c}`).join(", ")})` : ""}`);
console.log(problems.length ? `\nFAIL: ${problems.length} problem(s)\n- ${problems.join("\n- ")}` : `\nPASS in ${Math.round((Date.now() - t0) / 1000)} s`);
process.exit(problems.length ? 1 : 0);
