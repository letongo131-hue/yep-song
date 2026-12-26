// The ranking: a boat race to the finish line, then the podium. About 16 seconds.
import { useEffect, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { points } from "../lib/format";
import type { ScreenView, Standing } from "../lib/types";
import type { WaterEngine } from "./water/Water";
import { Boat, FinishLine, Swell } from "./Boat";
import { Podium } from "./Podium";
import { fit, useBeat, useCountUp, useUnit } from "./unit";
import { play } from "./sound";

const BASE = 1, BONUS = 3, SWEEP = 4, SURF = 5, DASH = 6, PODIUM = 7, SETTLED = 12;
//             base speed streak sweep surf dash podium 4th   3rd   2nd   1st   settled
const TIMES = [2, 3.2, 4.4, 5.8, 6.6, 8, 11.3, 11.9, 12.5, 13.2, 14.1, 15.4];
// Nobody has an earlier score after round 1, so the leaders ride in together.
const FIRST_ROUND = [0.1, 0.2, 0.3, 0.6, 1.3, 4, 7.3, 7.9, 8.5, 9.2, 10.1, 11.4];
const TOP = 17.5, LANE = 15.6, START = 73, LINE = 143;

export function WaveRace({ view, fresh, engine, sound }: { view: ScreenView; fresh: boolean; engine: RefObject<WaterEngine | null>; sound: boolean }) {
  const all = view.standings ?? [], opening = view.round_no === 1;
  const beat = useBeat(opening ? FIRST_ROUND : TIMES, fresh);
  const surfed = beat >= SURF;
  const now5 = all.filter((t) => t.rank <= 5 && t.total > 0);
  const old5 = opening ? [] : all.filter((t) => t.prev_rank <= 5 && t.prev_total > 0);
  const boats = surfed ? now5 : old5;
  const best = Math.max(1, ...boats.map((t) => (surfed ? t.total : t.prev_total + earned(t, beat))));
  const climber = opening ? undefined : all.filter((t) => t.total > 0 && t.prev_rank - t.rank >= 2).sort((a, b) => b.prev_rank - b.rank - (a.prev_rank - a.rank) || a.rank - b.rank)[0];

  useEffect(() => {
    if (beat === SWEEP) { engine.current?.sweep(); if (sound) play("wave"); }
    if (fresh || !sound) return;
    if (beat >= PODIUM && beat < 11 && now5.some((t) => t.rank === 12 - beat)) play("drop", 0.8);
    if (beat === 11 && now5.length > 0) play("reveal", 0.8);
  }, [beat, engine, sound, fresh]);

  return (
    <div className="race">
      <h1>Đua sóng: sau vòng {view.round_no}</h1>
      <AnimatePresence>
        {beat < PODIUM && (
          <motion.div key="course" className="course" initial={false} exit={{ opacity: 0, transition: { duration: 0.45 } }}>
            <div className="lanes">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="water-lane" style={{ top: `calc(var(--u) * ${TOP + i * LANE + 7.4})` }}><Swell kind={i % 2 ? "a" : "b"} seconds={7.5 - (i % 3)} tile={64 + (i % 3) * 7} /></div>)}</div>
            <FinishLine x={LINE} top={TOP - 5.5} height={LANE * 5 + 7.5} />
            <AnimatePresence>
              {boats.map((t) => <Lane key={t.table_no} t={t} place={surfed ? t.rank : t.prev_rank} total={surfed ? t.total : t.prev_total + earned(t, beat)}
                share={(surfed ? t.total : t.prev_total + earned(t, beat)) / best} beat={beat} />)}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
      {beat >= PODIUM && now5.length > 0 && <Podium top={now5} still={fresh} shown={(place) => beat >= 12 - place} />}
      {surfed && now5.length === 0 && <p className="empty">Chưa bàn nào ghi điểm. Vòng sau nhé!</p>}
      {beat >= SETTLED && climber && (
        <motion.p className="climber" initial={fresh ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.7 }}>
          Bứt phá nhất: <b>{climber.name}</b> vượt {climber.prev_rank - climber.rank} bậc, lên hạng {climber.rank}
        </motion.p>
      )}
    </div>
  );
}

/** The points shown so far, in the order they land: correct answer, speed, streak. */
const earned = (t: Standing, beat: number) => (beat >= BASE ? t.base ?? 0 : 0) + (beat >= 2 ? t.speed ?? 0 : 0) + (beat >= BONUS ? t.bonus ?? 0 : 0);

function Lane({ t, place, total, share, beat }: { t: Standing; place: number; total: number; share: number; beat: number }) {
  const u = useUnit(), surfed = beat >= SURF, dash = beat >= DASH;
  const shown = useCountUp(total, 850, surfed ? t.prev_total : total);
  const y = (TOP + (place - 1) * LANE) * u;
  // On the open water a boat's place follows its score. In the dash the leader crosses the line first.
  const x = (dash ? 155.5 - (place - 1) * 0.9 : START + 41 * share ** 2) * u;
  const landing = beat >= BASE && beat <= BONUS ? [t.base, t.speed, t.bonus][beat - 1] : null;
  const label = beat === 1 ? "đúng" : beat === 2 ? "tốc độ" : `chuỗi ${t.streak}`;
  return (
    <motion.div className="lane" style={{ zIndex: place }} initial={{ y, opacity: 0 }} animate={{ y, opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.5 } }} transition={{ type: "spring", stiffness: 46, damping: 12, opacity: { duration: 0.5 } }}>
      <span className="place num">{place}</span>
      <span className="who" style={{ fontSize: `calc(var(--u) * ${fit(t.name, 27, 6.6, 4.6)})` }}>{t.name}</span>
      <span className="total num">{points(shown)}</span>
      <AnimatePresence>
        {landing ? (
          <motion.span key={beat} className="gain num" initial={{ opacity: 0, y: "60%" }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}>
            +{points(landing)} {label}
          </motion.span>
        ) : null}
      </AnimatePresence>
      <motion.div className="float" initial={{ x: (surfed ? START - 34 : START) * u }} animate={{ x }} exit={{ x: (START - 40) * u, transition: { duration: 0.8 } }}
        transition={dash ? { duration: 1.75 + (place - 1) * 0.27, ease: [0.5, 0.02, 0.35, 1] } : { type: "spring", stiffness: 42, damping: 13 }}>
        <Boat no={t.table_no} size={18.5} streak={surfed || beat >= BONUS ? t.streak ?? 0 : Math.max(0, (t.streak ?? 0) - 1)} racing />
      </motion.div>
    </motion.div>
  );
}
