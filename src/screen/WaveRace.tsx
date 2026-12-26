import { useEffect, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { points } from "../lib/format";
import type { ScreenView, Standing } from "../lib/types";
import type { WaterEngine } from "./water/Water";
import { Boat, Spray } from "./Boat";
import { fit, useBeat, useCountUp, useUnit } from "./unit";
import { play } from "./sound";

//                base speed streak  wave  surf  5th  4th   3rd   2nd   1st   settle
const TIMES = [2, 3.2, 4.4, 6, 6.9, 10, 10.55, 11.1, 11.65, 12.3, 13.3];
const FIRST_ROUND = [0.4, 0.5, 0.6, 1.2, 2, 5.5, 6.05, 6.6, 7.15, 7.8, 9];
const TOP = 16, LANE = 14.6;

export function WaveRace({ view, fresh, engine, sound }: { view: ScreenView; fresh: boolean; engine: RefObject<WaterEngine | null>; sound: boolean }) {
  const all = view.standings ?? [];
  const opening = view.round_no === 1;
  const beat = useBeat(opening ? FIRST_ROUND : TIMES, fresh);
  const surfed = beat >= 5, settled = beat >= 11;
  const now5 = all.filter((t) => t.rank <= 5 && t.total > 0);
  const old5 = opening ? [] : all.filter((t) => t.prev_rank <= 5 && t.prev_total > 0);
  const boats = surfed ? now5 : old5;
  const climber = opening ? undefined : all.filter((t) => t.total > 0 && t.prev_rank > t.rank).sort((a, b) => b.prev_rank - b.rank - (a.prev_rank - a.rank) || a.rank - b.rank)[0];
  const best = Math.max(1, ...boats.map((t) => (surfed ? t.total : t.prev_total + earned(t, beat))));

  useEffect(() => { if (beat === 4) { engine.current?.sweep(); if (sound) play("wave"); } }, [beat, engine, sound]);

  return (
    <div className="race">
      <h1>Đua sóng: sau vòng {view.round_no}</h1>
      <AnimatePresence initial={!fresh}>
        {boats.map((t) => {
          const place = surfed ? t.rank : t.prev_rank, total = surfed ? t.total : t.prev_total + earned(t, beat);
          const cheer = beat >= 11 - place && beat < 11;
          return <Lane key={t.table_no} t={t} place={place} total={total} share={total / best} beat={beat} arriving={surfed} cheer={cheer} settled={settled} />;
        })}
      </AnimatePresence>
      {surfed && now5.length === 0 && <p className="empty">Chưa bàn nào ghi điểm. Vòng sau nhé!</p>}
      {settled && climber && climber.prev_rank - climber.rank >= 2 && (
        <motion.p className="climber" initial={fresh ? false : { opacity: 0, y: "40%" }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}>
          Bứt phá nhất: <b>{climber.name}</b> vượt {climber.prev_rank - climber.rank} bậc, lên hạng {climber.rank}
        </motion.p>
      )}
    </div>
  );
}

/** The points shown so far, in the order they land: correct answer, speed, streak. */
const earned = (t: Standing, beat: number) => (beat >= 1 ? t.base ?? 0 : 0) + (beat >= 2 ? t.speed ?? 0 : 0) + (beat >= 3 ? t.bonus ?? 0 : 0);

function Lane({ t, place, total, share, beat, arriving, cheer, settled }: { t: Standing; place: number; total: number; share: number; beat: number; arriving: boolean; cheer: boolean; settled: boolean }) {
  const u = useUnit();
  const shown = useCountUp(total, 850, arriving ? t.prev_total : total);
  const y = (TOP + (place - 1) * LANE) * u, x = (16 + 60 * share ** 1.5) * u;
  const landing = beat >= 1 && beat <= 3 ? [t.base, t.speed, t.bonus][beat - 1] : null;
  const label = beat === 1 ? "đúng" : beat === 2 ? "tốc độ" : `chuỗi ${t.streak}`;
  const lit = cheer || (settled && place === 1);
  return (
    <motion.div className="lane" style={{ zIndex: 10 - place }}
      initial={{ x: -70 * u, y, opacity: 0 }}
      animate={{ x: 0, y, opacity: 1 }}
      exit={{ x: -60 * u, opacity: 0, transition: { duration: 1, ease: [0.4, 0, 0.8, 0.6], opacity: { duration: 0.45 } } }}
      transition={{ type: "spring", stiffness: 42, damping: 11, mass: 1, delay: arriving ? place * 0.07 : 0, opacity: { duration: 0.5 } }}>
      <span className="place num">{place}</span>
      <motion.div className="float" initial={false} animate={{ x }} transition={{ type: "spring", stiffness: 50, damping: 13 }}>
        <motion.div animate={cheer ? { y: [0, -4.2 * u, 0] } : { y: 0 }} transition={{ duration: 0.6, ease: [0.3, 0, 0.3, 1] }}><Boat streak={beat >= 3 || arriving ? t.streak ?? 0 : 0} glow={lit} /></motion.div>
        <Spray show={cheer} />
        <div className="tag">
          <span className="who" style={{ fontSize: `calc(var(--u) * ${fit(t.name, 34, 6.4, 4.6)})` }}>{t.name}</span>
          <span className="total num">{points(shown)}</span>
        </div>
        <AnimatePresence>
          {landing ? (
            <motion.span key={beat} className="gain num" initial={{ opacity: 0, y: "70%" }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: "-50%" }} transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}>
              +{points(landing)} {label}
            </motion.span>
          ) : null}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
}
