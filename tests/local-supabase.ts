// A small stand-in for Supabase, so the whole app runs on one laptop with a local Postgres and made-up names.
// Start: npm run dev:server   (wipes the local song_test database, then prints the links)
// REALTIME=off refuses live sockets, to prove that polling alone carries the game.
import http from "node:http";
import type { Socket } from "node:net";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import pg from "pg";
import { fakeEmployees, HINTS, MASCOTS } from "../src/host/demo-data.ts";

const url = new URL(process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/song_test");
if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.pathname !== "/song_test") throw new Error("local song_test only");
const PORT = Number(process.env.PORT ?? 54329), APP = process.env.APP_URL ?? "http://localhost:5173";
const pool = new pg.Pool({ connectionString: url.href, max: 20 });
const HOST = randomUUID();
let realtime = process.env.REALTIME !== "off";

await pool.query("drop schema if exists game, auth, realtime, public cascade; create schema public;");
await pool.query(readFileSync("tests/supabase-stub.sql", "utf8"));
for (const f of readdirSync("supabase/migrations").sort()) await pool.query(readFileSync(`supabase/migrations/${f}`, "utf8"));
await pool.query("insert into game.hosts values ($1)", [HOST]);

async function call(role: "anon" | "authenticated", fn: string, args: Record<string, unknown>) {
  if (!/^[a-z_]+$/.test(fn) || Object.keys(args).some((k) => !/^p_[a-z0-9_]+$/.test(k))) throw new Error("bad call");
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query(`set local role ${role}`);
    await c.query("select set_config('test.uid', $1, true)", [role === "authenticated" ? HOST : ""]);
    const names = Object.keys(args);
    const values = names.map((k) => (args[k] !== null && typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k]));
    const r = await c.query(`select public.${fn}(${names.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as x`, values);
    await c.query("commit");
    return r.rows[0].x;
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}

if (process.env.EMPTY !== "1") {
  await call("authenticated", "host_import_employees", { p_rows: fakeEmployees(500) });
  await call("authenticated", "host_save_tables", { p_rows: Array.from({ length: 54 }, (_, i) => ({ table_no: i + 1, name: `Bàn ${i + 1}`, competing: i < 52 })) });
  const quiet = existsSync("data/no-prize.json") ? JSON.parse(readFileSync("data/no-prize.json", "utf8")) : [6, 7, 8, 9, 10];
  await pool.query("update game.tables set prize = false where table_no = any ($1)", [quiet]);
  const list = await call("authenticated", "host_get_directory", {});
  for (let r = 1; r <= 5; r++)
    await call("authenticated", "host_save_round", { p_round: r, p_mascot: MASCOTS[r - 1], p_mascot_url: null, p_singer: list[r * 37].id, p_photo_url: null, p_hint1: HINTS[r - 1][0], p_hint2: HINTS[r - 1][1] });
}

// ---------- just enough of the Realtime socket: join, heartbeat, broadcast ----------
type Client = { socket: Socket; topics: Map<string, string | null> };
const clients = new Set<Client>();
let peak = 0;
const frame = (s: string) => {
  const b = Buffer.from(s);
  const h = b.length < 126 ? Buffer.from([0x81, b.length]) : Buffer.from([0x81, 126, b.length >> 8, b.length & 255]);
  return Buffer.concat([h, b]);
};
async function onMessage(c: Client, raw: string) {
  const m = JSON.parse(raw);
  const v2 = Array.isArray(m);
  const [join, ref, topic, event] = v2 ? m : [m.join_ref, m.ref, m.topic, m.event];
  const reply = (status: string, response: object = {}) =>
    c.socket.write(frame(JSON.stringify(v2 ? [join, ref, topic, "phx_reply", { status, response }] : { join_ref: join, ref, topic, event: "phx_reply", payload: { status, response } })));
  if (event === "phx_join") {
    if (!(await call("anon", "may_listen", { p_topic: String(topic).replace(/^realtime:/, "") }))) return reply("error", { reason: "Unauthorized" });
    c.topics.set(topic, join);
    peak = Math.max(peak, [...clients].filter((x) => x.topics.size).length);
    return reply("ok", { postgres_changes: [] });
  }
  if (event === "phx_leave") c.topics.delete(topic);
  reply("ok");
}
async function flushPokes() {
  const { rows } = await pool.query("delete from realtime.messages returning topic, event");
  for (const r of rows) for (const c of clients) {
    const topic = `realtime:${r.topic}`;
    if (c.topics.has(topic)) c.socket.write(frame(JSON.stringify([c.topics.get(topic), null, topic, "broadcast", { type: "broadcast", event: r.event, payload: {} }])));
  }
}

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-max-age": "3600" };
const token = () => {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: HOST, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 36000 })}.local`;
};
const server = http.createServer(async (req, res) => {
  const send = (status: number, body?: unknown) => {
    res.writeHead(status, { ...cors, "content-type": "application/json" });
    res.end(body === undefined ? "" : JSON.stringify(body));
  };
  if (req.method === "OPTIONS") return send(204);
  let raw = "";
  for await (const part of req) raw += part;
  const path = new URL(req.url!, "http://x").pathname;
  const user = { id: HOST, aud: "authenticated", role: "authenticated", email: "host@local.test", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  try {
    if (path.startsWith("/rest/v1/rpc/")) {
      const fn = path.slice(13);
      const signedIn = (req.headers.authorization ?? "").endsWith(".local");
      const out = await call(signedIn ? "authenticated" : "anon", fn, raw ? JSON.parse(raw) : {});
      if (/^host_(action|reset|set_game|end_event|loto)/.test(fn)) await flushPokes();
      return out === "" ? send(204) : send(200, out);
    }
    if (path === "/auth/v1/token") {
      const b = JSON.parse(raw);
      if (b.password !== undefined && b.password !== "song") return send(400, { code: "invalid_credentials", error_code: "invalid_credentials", msg: "Invalid login credentials" });
      return send(200, { access_token: token(), token_type: "bearer", expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, refresh_token: "local", user });
    }
    if (path === "/auth/v1/user") return send(200, user);
    if (path === "/auth/v1/logout") return send(204);
    if (path === "/_dev/realtime") {               // POST on|off, or GET the connection counts
      if (raw) { realtime = raw === "on"; if (!realtime) clients.forEach((c) => c.socket.destroy()); }
      return send(200, { realtime, joined: [...clients].filter((x) => x.topics.size).length, open: clients.size, peak });
    }
    send(404, { message: "not found" });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    send(400, { code: "P0001", message, details: null, hint: null });
  }
});
server.on("upgrade", (req, socket: Socket) => {
  if (!realtime) { socket.end("HTTP/1.1 503 Service Unavailable\r\n\r\n"); return; }
  const accept = createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const c: Client = { socket, topics: new Map() };
  clients.add(c);
  let buf = Buffer.alloc(0);
  const gone = () => { clients.delete(c); };
  socket.on("close", gone).on("error", gone).on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 6) {
      let len = buf[1] & 127, at = 2;
      if (len === 126) { len = buf.readUInt16BE(2); at = 4; } else if (len === 127) { socket.destroy(); return; }
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4), body = Buffer.from(buf.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < len; i++) body[i] ^= mask[i & 3];
      const op = buf[0] & 15;
      buf = buf.subarray(at + 4 + len);
      if (op === 8) { socket.end(); return; }
      if (op === 1) onMessage(c, body.toString()).catch(() => socket.destroy());
    }
  });
});
server.listen(PORT, async () => {
  const [{ screen_key }] = (await pool.query("select screen_key from game.state")).rows;
  const { rows } = await pool.query("select token from game.tables order by table_no limit 2");
  console.log(`Local game ready, Realtime ${realtime ? "on" : "off"}.
Host:     ${APP}/host.html   (any email, password: song)
Audience: ${APP}/screen.html#/${screen_key}
${rows.map((t, i) => `Table ${i + 1}:  ${APP}/#/join/${t.token}`).join("\n")}`);
});
