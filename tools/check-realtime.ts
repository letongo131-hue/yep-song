// Milestone 0 check: can a phone that is not signed in join the private Realtime topic?
//   npm run check:realtime -- "https://…/screen.html#/KEY"      (copy the audience link from the host console)
import { readFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries([".env.production", ".env"].map((f) => (existsSync(f) ? readFileSync(f, "utf8") : "")).join("\n").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const url = process.env.VITE_SUPABASE_URL ?? env.VITE_SUPABASE_URL ?? "http://localhost:54329", key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "local";
const screenKey = /#\/([0-9a-f-]{36})/.exec(process.argv[2] ?? "")?.[1];
if (!screenKey) { console.error("Give the audience screen link in quotes."); process.exit(2); }

const client = createClient(url, key, { auth: { persistSession: false } });
const { data, error } = await client.rpc("get_screen_state", { p_key: screenKey, p_device: randomUUID() });
if (error || !data.ok) { console.error("The game did not answer:", error?.message ?? data.error); process.exit(1); }
if (!data.channel) { console.error("Three screens are already open. Close one, wait a minute, and try again."); process.exit(1); }

const join = (topic: string, isPrivate: boolean) => new Promise<boolean>((done) => {
  const t = setTimeout(() => done(false), 10_000);
  const ch = client.channel(topic, { config: { private: isPrivate } });
  ch.subscribe((s) => { if (s === "SUBSCRIBED" || s === "CHANNEL_ERROR") { clearTimeout(t); done(s === "SUBSCRIBED"); void client.removeChannel(ch); } });
});
const real = await join(data.channel, true), guessed = await join("game-guess", true), open = await join("anything", false);
console.log(real ? "OK    an unsigned phone can join the game's private topic" : "NOTE  an unsigned phone is refused: the game will run on polling only, which is supported");
console.log(guessed ? "BAD   a guessed private topic was accepted" : "OK    a guessed topic is refused");
console.log(open ? "BAD   public topics are open: turn off 'Allow public access' in Realtime settings" : "OK    public topics are closed");
process.exit(guessed || open ? 1 : 0);
