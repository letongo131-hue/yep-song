// The ranking: a boat race that starts in last round's order, overtakes into the new one, crosses the finish line and ends on the podium.
import { useEffect, useMemo, type RefObject } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useTransform, type MotionValue } from "motion/react";
import { points } from "../lib/format";
import type { ScreenView, Standing } from "../lib/types";
import type { WaterEngine } from "./water/Water";
import { Boat, FinishLine, Swell } from "./Boat";
import { Podium } from "./Podium";
import { plan, spot, type Course } from "./overtakes";
import { fit, useBeat, useCountUp, useUnit } from "./unit";
import { play } from "./sound";

const BASE = 1, BONUS = 3, SWEEP = 4, PODIUM = 6, SETTLED = 11;
const TOP = 17.5, LANE = 13.2, LINE = 143;

/** When each beat starts: base, speed, streak, sweep, dash, podium, 4th, 3rd, 2nd, 1st, settled. More overtakes make a longer race. */
const beats = (points: number[], c: Course) => [...points, c.sweep, c.dash, ...[3.3, 3.9, 4.5, 5.2, 6.1, 7.4].map((s) => c.dash + s)];

export function WaveRace({ view, fresh, engine, sound }: { view: ScreenView; fresh: boolean; engine: RefObject<WaterEngine | null>; sound: boolean }) {
  const all = view.standings ?? [], opening = view.round_no === 1;
  // Nobody has an earlier score after round 1, so the points land while the leaders ride in.
  const course = useMemo(() => plan(all, opening ? 3.2 : 5.4), [view.round_no, view.standings]);
  const beat = useBeat(beats(opening ? [0.1, 0.2, 0.3] : [2, 3.2, 4.4], course), fresh);
  const clock = useMotionValue(0);
  const now5 = all.filter((t) => t.rank <= 5 && t.total > 0);
  const boats = all.filter((t) => course.start.includes(t.table_no));
  const places = Math.min(5, boats.length);
  const climber = opening ? undefined : all.filter((t) => t.total > 0 && t.prev_rank - t.rank >= 2).sort((a, b) => b.prev_rank - b.rank - (a.prev_rank - a.rank) || a.rank - b.rank)[0];

  useEffect(() => {
    if (fresh) return;
    const run = animate(clock, 40, { duration: 40, ease: "linear" });
    return () => run.stop();
  }, [clock, fresh]);
  useEffect(() => {
    if (beat === SWEEP) { engine.current?.sweep(); if (sound) play("wave"); }
    if (fresh || !sound) return;
    if (beat >= PODIUM && beat < 10 && now5.some((t) => t.rank === 11 - beat)) play("drop", 0.8);
    if (beat === 10 && now5.length > 0) play("reveal", 0.8);
  }, [beat, engine, sound, fresh]);

  return (
    <div className="race">
      <h1>Đua sóng: sau vòng {view.round_no}</h1>
      <AnimatePresence>
        {beat < PODIUM && (
          <motion.div key="course" className="course" initial={false} exit={{ opacity: 0, transition: { duration: 0.45 } }}>
            <div className="lanes">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="water-lane" style={{ top: `calc(var(--u) * ${TOP + i * LANE + 7.4})` }}><Swell kind={i % 2 ? "a" : "b"} seconds={7.5 - (i % 3)} tile={64 + (i % 3) * 7} /></div>)}</div>
            <FinishLine x={LINE} top={TOP - 5.5} height={LANE * 6 + 3} />
            {Array.from({ length: places }, (_, i) => <span key={i} className="place num" style={{ top: `calc(var(--u) * ${TOP + i * LANE + 1.8})` }}>{i + 1}</span>)}
            {boats.map((t) => <Lane key={t.table_no} t={t} beat={beat} course={course} clock={clock} opening={opening} />)}
          </motion.div>
        )}
      </AnimatePresence>
      {beat >= PODIUM && now5.length > 0 && <Podium top={now5} still={fresh} shown={(place) => beat >= 11 - place} />}
      {beat >= PODIUM && now5.length === 0 && <p className="empty">Chưa bàn nào ghi điểm. Vòng sau nhé!</p>}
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

function Lane({ t, beat, course, clock, opening }: { t: Standing; beat: number; course: Course; clock: MotionValue<number>; opening: boolean }) {
  const u = useUnit();
  const shown = useCountUp(beat >= SWEEP ? t.total : t.prev_total + earned(t, beat), 850, t.prev_total);
  const at = useTransform(clock, (s) => spot(course, t.table_no, s));
  const y = useTransform(at, (p) => (TOP + p.lane * LANE) * u);
  const x = useTransform(() => (at.get().x - (opening ? 45 * Math.max(0, 1 - clock.get() / 1.8) ** 3 : 0)) * u);
  const opacity = useTransform(() => at.get().alpha * Math.min(1, clock.get() / 0.5));
  const text = useTransform(at, (p) => p.text);
  const zIndex = useTransform(at, (p) => 1 + Math.round(p.slot));
  const landing = !opening && beat >= BASE && beat <= BONUS ? [t.base, t.speed, t.bonus][beat - 1] : null;
  const label = beat === 1 ? "đúng" : beat === 2 ? "tốc độ" : `chuỗi ${t.streak}`;
  return (
    <motion.div className="lane" style={{ y, opacity, zIndex }}>
      <motion.div className="float" style={{ x }}>
        <Boat no={t.table_no} size={16.5} streak={beat >= BONUS ? t.streak ?? 0 : Math.max(0, (t.streak ?? 0) - 1)} racing />
      </motion.div>
      <motion.div className="tag" style={{ opacity: text }}>
        <span className="who" style={{ fontSize: `calc(var(--u) * ${fit(t.name, 27, 6.6, 4.6)})` }}>{t.name}</span>
        <span className="total num">{points(shown)}</span>
        <AnimatePresence>
          {landing ? (
            <motion.span key={beat} className="gain num" initial={{ opacity: 0, y: "60%" }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}>
              +{points(landing)} {label}
            </motion.span>
          ) : null}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
}
