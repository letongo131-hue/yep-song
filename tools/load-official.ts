// One-time loader. Prints counts only, never names, hints, tokens or server messages, because logs here are public.
import { constants, createDecipheriv, createHash, generateKeyPairSync, privateDecrypt } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { isDemo } from "../src/host/demo-data.ts";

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
if (before.screen.phase !== "waiting" || before.tables.some((t: any) => t.joined)) stop("the game is in use, nothing changed");
if (people.length !== 518 || before.tables.length !== 50) stop("the live data is not what was loaded, nothing changed");

// Step 1 makes the key and stops, so its public half can be handed out while step 2 waits.
const KEY = `${process.env.RUNNER_TEMP ?? "/tmp/off"}/load-official-2.pem`;
if (process.argv[2] === "key") {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 4096 });
  writeFileSync(KEY, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  writeFileSync("public2.json", JSON.stringify({ key: publicKey.export({ type: "spki", format: "der" }).toString("base64"), now }));
  process.exit(0);
}
const privateKey = readFileSync(KEY, "utf8");
let box = "";
for (let i = 0; i < 80 && !box; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  try {
    if (local) { if (existsSync(local)) box = readFileSync(local, "utf8"); }
    else { execFileSync("git", ["fetch", "-q", "--depth=1", "origin", "load-official-data"], { stdio: "ignore" }); box = execFileSync("git", ["show", "FETCH_HEAD:box2.json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); }
  } catch { /* not there yet */ }
}
if (!box) stop("no list arrived, nothing changed");
const b = JSON.parse(box), B = (s: string) => Buffer.from(s, "base64");
const d = createDecipheriv("aes-256-gcm", privateDecrypt({ key: privateKey, oaepHash: "sha256", padding: constants.RSA_PKCS1_OAEP_PADDING }, B(b.key)), B(b.iv));
d.setAuthTag(B(b.tag));
const plan = JSON.parse(Buffer.concat([d.update(B(b.data)), d.final()]).toString("utf8"));
const again = await ask("host_get_state"), current: { name: string; dept: string }[] = await ask("host_get_directory");
if (again.screen.version !== before.screen.version || again.tables.some((t: any) => t.joined) || current.length !== 518) stop("someone is using the game, nothing changed");
// Two people can share a name and a team. The database needs them told apart, so each gets a number after the team.
const same = (p: any) => plan.split.some((x: any) => x.name === p.name && x.dept === p.dept);
if (plan.split.length !== 2 || current.filter(same).length !== 2) stop("the two people were not found, nothing changed");
if (again.rounds.some((r: any) => current.some((p: any) => p.id === r.singer_id && same(p)))) stop("one of them sings, nothing changed");
const rows = current.flatMap((p) => (same(p) ? [1, 2].map((n) => ({ name: p.name, dept: `${p.dept} (${n})` })) : [{ name: p.name, dept: p.dept }]));
await ask("host_import_employees", { p_rows: rows });
await ask("host_save_tables", { p_rows: [...again.tables.map(({ table_no, name, competing }: any) => ({ table_no, name, competing })), ...[51, 52].map((n) => ({ table_no: n, name: `Bàn ${n}`, competing: true }))] });

const after = await ask("host_get_state"), list = await ask("host_get_directory"), have = new Set(list.map((p: any) => `${p.name}|${p.dept}`));
const singers = (s: any) => JSON.stringify(s.rounds);
console.log("DONE", JSON.stringify({ phase: after.screen.phase, people: list.length, all_match: list.length === rows.length && rows.every((p) => have.has(`${p.name}|${p.dept}`)),
  rounds: after.rounds.length, rounds_unchanged: singers(again) === singers(after), tables: after.tables.length, competing: after.tables.filter((t: any) => t.competing).length,
  codes: new Set(after.tables.map((t: any) => t.token)).size, old_qr_unchanged: tokens(again) === tokens({ tables: after.tables.filter((t: any) => t.table_no <= 50) }) }));
process.exit(0);
