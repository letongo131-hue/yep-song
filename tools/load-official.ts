// One-time loader. Prints counts only, never names, hints, tokens or server messages, because logs here are public.
import { constants, createDecipheriv, createHash, generateKeyPairSync, privateDecrypt } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { demoTables, isDemo } from "../src/host/demo-data.ts";

const local = process.env.LOCAL_BOX;
const env = Object.fromEntries(readFileSync(".env.production", "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const url = local ? "http://localhost:54329" : env.VITE_SUPABASE_URL, key = local ? "local" : env.VITE_SUPABASE_PUBLISHABLE_KEY;
const stop = (why: string): never => { console.log(`STOPPED: ${why}`); process.exit(1); };
const c = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const auth = await c.auth.signInWithPassword({ email: process.env.LOAD_EMAIL!, password: process.env.LOAD_PASSWORD! });
if (auth.error) stop("sign-in failed");
async function ask(fn: string, args = {}): Promise<any> {
  const { data, error } = await c.rpc(fn, args);
  if (error) stop(`${fn} refused: ${/^[A-Z_]+/.exec(error.message)?.[0] ?? "unknown"}`); // the rest of the message can hold names
  return data;
}
const tokens = (s: any) => createHash("sha256").update(s.tables.map((t: any) => `${t.table_no} ${t.token}`).sort().join()).digest("hex");

const before = await ask("host_get_state"), people = await ask("host_get_directory");
const now = JSON.stringify({ phase: before.screen.phase, round: before.screen.round_no, people: people.length, demo: isDemo(people), rounds: before.rounds.length,
  tables: before.tables.length, competing: before.tables.filter((t: any) => t.competing).length, phones: before.tables.filter((t: any) => t.joined).length });
console.log("NOW", now);
if (people.length > 0 && !isDemo(people)) stop("a real list is already there, nothing changed");

// Step 1 makes the key and stops, so its public half can be handed out while step 2 waits.
const KEY = `${process.env.RUNNER_TEMP ?? "/tmp/off"}/load-official.pem`;
if (process.argv[2] === "key") {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 4096 });
  writeFileSync(KEY, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  writeFileSync("public.json", JSON.stringify({ key: publicKey.export({ type: "spki", format: "der" }).toString("base64"), now }));
  process.exit(0);
}
const privateKey = readFileSync(KEY, "utf8");
let box = "";
for (let i = 0; i < 80 && !box; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  try {
    if (local) { if (existsSync(local)) box = readFileSync(local, "utf8"); }
    else { execFileSync("git", ["fetch", "-q", "--depth=1", "origin", "load-official-data"], { stdio: "ignore" }); box = execFileSync("git", ["show", "FETCH_HEAD:box.json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); }
  } catch { /* not there yet */ }
}
if (!box) stop("no list arrived, nothing changed");
const b = JSON.parse(box), B = (s: string) => Buffer.from(s, "base64");
const d = createDecipheriv("aes-256-gcm", privateDecrypt({ key: privateKey, oaepHash: "sha256", padding: constants.RSA_PKCS1_OAEP_PADDING }, B(b.key)), B(b.iv));
d.setAuthTag(B(b.tag));
const plan = JSON.parse(Buffer.concat([d.update(B(b.data)), d.final()]).toString("utf8"));
if (plan.rounds.length !== 5 || plan.rounds.some((r: any) => !plan.people.some((p: any) => p.name === r.name && p.dept === r.dept))) stop("the list does not fit the rounds, nothing changed");

const again = await ask("host_get_state"), current = await ask("host_get_directory");
if (again.screen.version !== before.screen.version || again.tables.some((t: any) => t.joined && !before.tables.find((x: any) => x.table_no === t.table_no)?.joined) || (current.length > 0 && !isDemo(current))) stop("someone is using the game, nothing changed");
if (current.length > 0) { await ask("host_reset", { p_confirm: "RESET" }); await ask("host_purge_people", { p_confirm: "DELETE" }); }
if (again.tables.length === 0) await ask("host_save_tables", { p_rows: demoTables() });
await ask("host_import_employees", { p_rows: plan.people });
const list = await ask("host_get_directory");
for (const r of plan.rounds) await ask("host_save_round", { p_round: r.round, p_mascot: r.mascot, p_mascot_url: null, p_photo_url: null, p_hint1: r.hint1, p_hint2: r.hint2,
  p_singer: list.find((p: any) => p.name === r.name && p.dept === r.dept).id });

const after = await ask("host_get_state"), have = new Set(list.map((p: any) => `${p.name}|${p.dept}`));
console.log("DONE", JSON.stringify({ phase: after.screen.phase, people: list.length, all_match: list.length === plan.people.length && plan.people.every((p: any) => have.has(`${p.name}|${p.dept}`)),
  rounds_match: plan.rounds.filter((r: any) => after.rounds.some((x: any) => x.round_no === r.round && x.singer_name === r.name && x.hint1 === r.hint1 && x.hint2 === r.hint2)).length,
  tables: after.tables.length, qr_unchanged: before.tables.length === 0 || tokens(before) === tokens(after), phones: after.tables.filter((t: any) => t.joined).length }));
process.exit(0);
