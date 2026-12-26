// Employee names live in this module's memory only: never in storage, the URL or the console.
import { useEffect, useState } from "react";
import { buildIndex, type Person } from "../lib/vnSearch";
import type { Phase } from "../lib/types";
import { getDirectory } from "./api";

export type Directory = { index: ReturnType<typeof buildIndex>; byId: Map<string, Person> };
const MAX_AGE = 4 * 60 * 60 * 1000;
const ALLOWED: Phase[] = ["lobby", "performing", "guessing", "locked", "revealed", "leaderboard"];

export function useDirectory(token: string, device: string, phase: Phase | undefined) {
  const [dir, setDir] = useState<Directory | null>(null);
  const [expired, setExpired] = useState(false);
  const [round, setRound] = useState(0); // bumped to download again
  const allowed = phase !== undefined && ALLOWED.includes(phase);
  // After 4 hours the list goes, and comes back only when this phone needs it to answer.
  const wanted = allowed && (!expired || phase === "performing" || phase === "guessing");

  useEffect(() => { if (phase === "finale" || phase === "finished") setDir(null); }, [phase]);

  useEffect(() => {
    if (!wanted || dir) return;
    let alive = true, tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const people = await getDirectory(token, device);
        if (!alive) return;
        if (people.length > 0) {
          setDir({ index: buildIndex(people), byId: new Map(people.map((p) => [p.id, p])) });
          setExpired(false);
          return;
        }
      } catch { /* try again below */ }
      if (alive) timer = setTimeout(load, Math.min(1000 * 2 ** tries++, 8000));
    };
    void load();
    return () => { alive = false; clearTimeout(timer); };
  }, [wanted, dir, token, device, round]);

  useEffect(() => {
    if (!dir) return;
    const loaded = Date.now();
    // Phones pause timers while locked, so also check the age whenever the page comes back.
    const check = () => { if (Date.now() - loaded >= MAX_AGE) { setExpired(true); setDir(null); } };
    const id = setInterval(check, 60_000);
    const wipe = () => setDir(null);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pagehide", wipe);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", check); window.removeEventListener("pagehide", wipe); };
  }, [dir]);

  return { dir, reload: () => { setDir(null); setRound((r) => r + 1); } };
}
