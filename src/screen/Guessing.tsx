import { useEffect, useRef, useState, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { guessClock, useServerNow } from "../lib/live";
import { clockText } from "../lib/format";
import type { ScreenView } from "../lib/types";
import type { WaterEngine } from "./water/Water";
import { fit, WIDTH } from "./unit";
import { play } from "./sound";

// Where pop-ups land, in units: clear of the figure, the clock and the hints.
const SPOTS: [number, number][] = [[29, 44], [152, 47], [41, 58], [138, 58], [26, 70], [151, 69]];
type Pop = { id: number; spot: number; text: string };

function usePops(view: ScreenView, engine: RefObject<WaterEngine | null>, sound: boolean) {
  const [pops, setPops] = useState<Pop[]>([]);
  const seen = useRef<Set<number> | null>(null);
  const queue = useRef<{ no: number; name: string }[]>([]);
  const busy = useRef<(number | null)[]>(SPOTS.map(() => null));
  const next = useRef(0);

  useEffect(() => {
    const old = seen.current;
    seen.current = new Set(view.submitted.map((t) => t.table_no));
    if (old) for (const t of view.submitted) if (!old.has(t.table_no)) queue.current.push({ no: t.table_no, name: t.name }); // after a reload, earlier answers stay quiet
  }, [view.submitted]);

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const id = setInterval(() => {
      const q = queue.current;
      if (q.length === 0) return;
      const spot = busy.current.indexOf(null);
      if (spot < 0) return;
      // In a rush, one ripple carries three tables, so all of them still appear.
      const rush = q.length > 9, group = q.splice(0, rush ? 3 : 1);
      const pop = { id: next.current++, spot, text: group.length > 1 ? `Bàn ${group.map((g) => g.no).join(", ")}` : group[0].name };
      busy.current[spot] = pop.id;
      setPops((p) => [...p, pop]);
      const [x, y] = SPOTS[spot];
      engine.current?.drop((x - WIDTH / 2) / 100, (50 - y) / 100, 1.3);
      if (sound) play("drop", 0.6);
      const t = setTimeout(() => { timers.delete(t); busy.current[spot] = null; setPops((p) => p.filter((o) => o.id !== pop.id)); }, rush ? 1000 : 1800);
      timers.add(t);
    }, 120);
    return () => { clearInterval(id); timers.forEach(clearTimeout); };
  }, [engine, sound]);
  return pops;
}

export function Guessing({ view, now, engine, sound }: { view: ScreenView; now: () => number; engine: RefObject<WaterEngine | null>; sound: boolean }) {
  const locked = view.phase === "locked";
  const clock = guessClock(view, useServerNow(now, 100, !locked));
  const pops = usePops(view, engine, sound);
  const hints = [view.hint1, view.hint2];
  return (
    <div className="guessing">
      <div className="round"><p>Vòng {view.round_no}</p><h2 style={{ fontSize: `calc(var(--u) * ${fit(view.mascot_name ?? "", 58, 8, 4.8)})` }}>{view.mascot_name}</h2></div>
      {locked || clock.stage === "over" ? <p className="locked">{locked ? "Đã khoá đáp án" : "Hết giờ!"}</p>
        : clock.stage === "countdown" ? <p className="countdown num" key={clock.countdown}>{clock.countdown}</p>
        : <p className={clock.left <= 10_000 ? "timer num urgent" : "timer num"}>{clockText(clock.left)}</p>}
      <AnimatePresence>
        {pops.map((p) => (
          <motion.p key={p.id} className="pop" style={{ left: `calc(var(--u) * ${SPOTS[p.spot][0]})`, top: `calc(var(--u) * ${SPOTS[p.spot][1]})`, x: "-50%", y: "-50%" }}
            initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 1.08 }} transition={{ type: "spring", duration: 0.45, bounce: 0.25 }}>
            {p.text}
          </motion.p>
        ))}
      </AnimatePresence>
      <div className="foot">
        <ol>
          {hints.map((h, i) => h && (
            <motion.li key={i} initial={{ opacity: 0, y: "60%" }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
              style={{ fontSize: `calc(var(--u) * ${fit(h, 125, 6, 4.6)})` }}>{h}</motion.li>
          ))}
        </ol>
        <p className="answered"><b className="num">{view.submitted.length}/{view.tables_total}</b> bàn đã chốt</p>
      </div>
    </div>
  );
}
