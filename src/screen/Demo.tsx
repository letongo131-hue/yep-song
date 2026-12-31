// Replays scenes with made-up scores: screen.html#/demo/race, /race1, /overtake, /finale, /attendance, /guessing, /reveal, /water/… 
import { useMemo, useState, useEffect } from "react";
import type { ScreenView, Standing } from "../lib/types";
import { Stage } from "./Stage";

const NAMES = Array.from({ length: 52 }, (_, i) => `Bàn ${i + 1}`);

function standings(round: number): Standing[] {
  const score = (t: number, r: number) => ((t * 37 + r * 91) % 10 < 6 ? 500 + ((t * 53 + r * 17) % 600) : 0);
  const row = NAMES.map((name, i) => {
    let streak = 0, total = 0, prev = 0, base = 0, speed = 0, bonus = 0;
    for (let r = 1; r <= round; r++) {
      const s = score(i + 1, r);
      prev = total;
      streak = s ? streak + 1 : 0;
      base = s ? 500 : 0; speed = s ? s - 500 : 0; bonus = streak < 2 ? 0 : streak === 2 ? 100 : streak === 3 ? 200 : 300;
      total += base + speed + bonus;
    }
    return { table_no: i + 1, name, total, prev_total: prev, base, speed, bonus, streak, rank: 0, prev_rank: 0 };
  });
  [...row].sort((a, b) => b.prev_total - a.prev_total || a.table_no - b.table_no).forEach((r, i) => { r.prev_rank = i + 1; });
  return row.sort((a, b) => b.total - a.total || a.table_no - b.table_no).map((r, i) => ({ ...r, rank: i + 1 }));
}

/** Tables 1 to 5 lead in order, then table 6 takes 5th place from table 5. */
function overtake(): Standing[] {
  return NAMES.map((name, i) => {
    const no = i + 1, prev_total = no <= 6 ? 2300 - no * 100 : 1600 - no * 20, speed = no === 5 ? 120 : no === 6 ? 480 : no < 5 ? 400 - no * 20 : 0, base = no <= 6 ? 500 : 0;
    const rank = no === 5 ? 6 : no === 6 ? 5 : no;
    return { table_no: no, name, rank, prev_rank: no, prev_total, base, speed, bonus: 0, streak: base ? 1 : 0, total: prev_total + base + speed };
  }).sort((a, b) => a.rank - b.rank);
}

const DRAW = [30, 47, 11, 39, 25, 4, 48, 23, 41, 2, 17, 36, 50, 32, 8, 21, 29, 45, 38, 13, 34];
/** #/demo/loto calls a number every 2 seconds. loto-kinh and loto-donggiai end in a win, loto-xong is the closing picture. */
function loto(scene: string, n: number): ScreenView["loto"] {
  const base = { run: 1, max: 50, version: n, near: 0, winners: [] }, step = Math.floor(n / 3);
  const win = (no: number, row_no: number, numbers: number[], seq: number) => ({ table_no: no, name: `Bàn ${no}`, row_no, numbers, seq });
  if (scene === "loto-xong") return { ...base, phase: "closed", calls: DRAW, winners: [win(12, 1, [8, 17, 30, 39, 44], 18), win(31, 4, [4, 11, 23, 34, 41], 21)] };
  if (step === 0) return { ...base, phase: "ready", calls: [] };
  if (scene === "loto") return { ...base, phase: "playing", calls: DRAW.slice(0, step - 1), near: Math.max(0, step - 9) };
  if (step < 3) return { ...base, phase: "playing", calls: DRAW.slice(0, 15 + step), near: 6 };
  const calls = [...DRAW.slice(0, 17), 44];
  return { ...base, phase: "won", calls, winners: scene === "loto-donggiai" ? [win(12, 1, [8, 17, 30, 39, 44], 18), win(31, 4, [4, 11, 29, 36, 44], 18)] : [win(12, 1, [8, 17, 30, 39, 44], 18)] };
}

function fake(scene: string): ScreenView {
  const round = /\d/.exec(scene) ? Number(/\d/.exec(scene)![0]) : 3;
  const v: ScreenView = {
    server_now: "", version: 1, phase: "waiting", round_no: round, starts_at: null, ends_at: null, mascot_name: ["Cá Chép Mưa", "Rái Cá Sông", "Gấu Băng", "Hạc Sương", "Sứa Đèn Lồng"][round - 1] ?? "", mascot_image_url: null,
    hint1: null, hint2: null, tables_total: 52, attendance: null, joined_count: 0, submitted: [], singer: null, correct_tables: null, standings: null,
  };
  if (scene.startsWith("loto")) return { ...v, round_no: 0, active_game: "loto", loto: loto(scene, 0) };
  if (scene.startsWith("race")) return { ...v, phase: "leaderboard", standings: standings(round) };
  if (scene === "overtake") return { ...v, phase: "leaderboard", standings: overtake() };
  if (scene === "finale") return { ...v, phase: "finale", round_no: 5, standings: standings(5) };
  if (scene === "attendance") return { ...v, phase: "lobby", round_no: 0 };
  if (scene.startsWith("guess")) return { ...v, phase: "guessing", starts_at: new Date(Date.now() + 3000).toISOString(), ends_at: new Date(Date.now() + 93000).toISOString() };
  if (scene.startsWith("reveal")) return { ...v, phase: "revealed", singer: { name: "Nguyễn Trần Thiện", dept: "Kế toán", photo_url: null }, correct_tables: [1, 2, 3, 7, 9, 12] };
  if (scene.startsWith("perform")) return { ...v, phase: "performing" };
  return { ...v, round_no: 0 };
}

export default function Demo({ scene }: { scene: string }) {
  const start = useMemo(() => fake(scene), [scene]);
  const [n, setN] = useState(0);
  const live = scene.startsWith("loto") || scene === "attendance" || scene.startsWith("guess");
  useEffect(() => { if (!live) return; const id = setInterval(() => setN((x) => x + 1), 700); return () => clearInterval(id); }, [live]);
  const order = useMemo(() => NAMES.map((name, i) => ({ table_no: i + 1, name })).sort((a, b) => ((a.table_no * 23) % 53) - ((b.table_no * 23) % 53)), []);
  const view = useMemo<ScreenView>(() => {
    if (scene === "attendance") {
      const joined = new Set(order.slice(0, n * 2).map((t) => t.table_no));
      return { ...start, joined_count: joined.size, attendance: NAMES.map((name, i) => ({ table_no: i + 1, name, joined: joined.has(i + 1), online: i !== 16 })) };
    }
    if (scene.startsWith("loto")) return { ...start, loto: loto(scene, n) };
    if (scene.startsWith("guess")) {
      const answers = n < 8 ? 0 : n > 62 ? 52 : Math.floor((n - 8) / 1.5);
      return { ...start, submitted: order.slice(0, answers), hint1: n > 45 ? "Luôn mang theo ô, kể cả ngày nắng" : null, hint2: n > 88 ? "Từng thi hát ở hội diễn năm trước" : null };
    }
    return start;
  }, [scene, n, start, order]);
  return <Stage view={view} now={Date.now} fresh={false} online sound />;
}
