import { motion } from "motion/react";
import { points } from "../lib/format";
import type { Standing } from "../lib/types";
import { Boat, Spray, STEPS, Swell } from "./Boat";
import { fit, useUnit } from "./unit";

// Heights in units, matching tools/render_art.py. The picture also shows the top face, so it is a little taller.
const HEIGHT: Record<number, number> = { 1: 37, 2: 30, 3: 24, 4: 18, 5: 14 };
const picture = (place: number) => HEIGHT[place] * 0.9877 + 16 * 0.1564 + 1.8;
const ORDER = [4, 2, 1, 3, 5], PITCH = 30.5, FLOOR = 98;

/** Five steps rising out of the water. `shown(place)` says which tables have arrived. */
export function Podium({ top, shown, still, champion = false, scale = 1 }: { top: Standing[]; shown: (place: number) => boolean; still: boolean; champion?: boolean; scale?: number }) {
  const u = useUnit();
  return (
    <div className="podium" style={{ transform: `scale(${scale})` }}>
      {ORDER.map((place, i) => {
        const t = top.find((x) => x.rank === place);
        if (!t || !shown(place)) return null;
        const h = picture(place), first = place === 1, gold = first && champion;
        return (
          <div key={place} className="column" style={{ left: `calc(var(--u) * ${88.89 + (i - 2) * PITCH})`, zIndex: first ? 3 : 1 }}>
            <motion.div className="block" initial={still ? false : { y: h * 1.15 * u }} animate={{ y: 0 }} transition={{ type: "spring", stiffness: 70, damping: 15 }}
              style={{ height: `calc(var(--u) * ${h})`, bottom: `calc(var(--u) * ${100 - FLOOR})` }}>
              <img src={STEPS[place]} alt="" />
            </motion.div>
            <motion.div className="crew" initial={still ? false : { y: -26 * u, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
              transition={{ type: "spring", stiffness: 85, damping: 12, delay: still ? 0 : 0.35, opacity: { duration: 0.25, delay: still ? 0 : 0.35 } }}
              style={{ bottom: `calc(var(--u) * ${100 - FLOOR + h - 6.2})` }}>
              <p className="who" style={{ fontSize: `calc(var(--u) * ${fit(t.name, 29, first ? 7.6 : 6.2, 4.6)})` }}>{t.name}</p>
              <p className="total num">{points(t.total)}</p>
              <Boat no={t.table_no} size={first ? 25 : 20} glow={first} winner={gold} />
              <Spray show={!still && first} />
            </motion.div>
          </div>
        );
      })}
      <div className="moat"><Swell kind="b" seconds={16} tile={74} /><Swell kind="a" seconds={11} tile={62} /></div>
    </div>
  );
}
