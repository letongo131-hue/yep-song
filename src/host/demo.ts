// The demo: made-up people to practise with, and computer players for tables where nobody has logged in.
import { useEffect, useRef, useState } from "react";
import type { HostState } from "../lib/types";
import { api, type Employee } from "./api";
import { demoPeople, demoRounds, demoTables, isDemo } from "./demo-data";
import { clearResults } from "./results";

/** Only ever called when there is no employee list yet, or when the list is the demo's own. */
export async function loadDemo(s: HostState) {
  await api.importEmployees(demoPeople());
  if (s.tables.length === 0) await api.saveTables(demoTables());
  for (const r of demoRounds(await api.employees())) await api.saveRound({ ...r, mascotUrl: "", photoUrl: "" });
}

/** Tables and their QR codes stay, so printed cards keep working. */
export async function clearDemo() {
  if (!isDemo(await api.employees())) throw new Error("NOT_DEMO");
  await api.reset();
  await api.purge();
  clearResults();
}

export type Demo = { on: boolean; bots: boolean; setBots: (on: boolean) => void };

/** Answers for the empty tables, between 5 and 45 seconds into the round. Does nothing with a real employee list. */
export function useDemo(s: HostState | null): Demo {
  const [people, setPeople] = useState<Employee[]>([]), [bots, setBots] = useState(true);
  const count = s?.employees ?? 0;
  useEffect(() => {
    let alive = true;
    setPeople([]);
    if (count > 0) void api.employees().then((p) => { if (alive) setPeople(p); }).catch(() => {});
    return () => { alive = false; };
  }, [count]);
  const on = people.length === count && isDemo(people);

  const latest = useRef(s);
  latest.current = s;
  const opened = s?.screen.phase === "guessing" ? s.screen.starts_at : null;
  useEffect(() => {
    if (!opened || !on || !bots) return;
    const plan = new Map<number, number>(), sending = new Set<number>();
    const id = setInterval(() => {
      const c = latest.current;
      if (!c || c.screen.starts_at !== opened || c.screen.phase !== "guessing") return;
      const since = Date.parse(c.screen.server_now) - Date.parse(opened);
      const singer = c.rounds.find((r) => r.round_no === c.screen.round_no)?.singer_id;
      for (const t of c.tables) {
        if (!t.competing || t.joined || t.answered || sending.has(t.table_no) || sending.size >= 4) continue;
        if (!plan.has(t.table_no)) plan.set(t.table_no, 5000 + Math.random() * 40_000);
        if (since < plan.get(t.table_no)!) continue;
        // Some tables are better at this than others, so the race has favourites.
        const right = Math.random() < 0.35 + ((t.table_no * 7) % 10) * 0.05;
        const pick = right && singer ? singer : people[Math.floor(Math.random() * people.length)].id;
        sending.add(t.table_no);
        void api.submitFor(t.table_no, pick).catch(() => {}).finally(() => setTimeout(() => sending.delete(t.table_no), 1500));
      }
    }, 300);
    return () => clearInterval(id);
  }, [opened, on, bots, people]);
  return { on, bots, setBots };
}
