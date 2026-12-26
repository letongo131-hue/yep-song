// Places 5 to 3 climb the podium, the last two race to the line, one wave, then the champion. About 40 seconds.
import { useEffect, useMemo, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { points } from "../lib/format";
import type { ScreenView, Standing } from "../lib/types";
import type { WaterEngine } from "./water/Water";
import { Boat, FinishLine, Swell } from "./Boat";
import { Podium } from "./Podium";
import { fit, useBeat, useUnit } from "./unit";
import { play } from "./sound";

type Step = { at: number; show: "title" | "place" | "duel" | "wave" | "cross" | "champion" | "party"; place?: number };

function script(top: Standing[]): Step[] {
  const steps: Step[] = [{ at: 0, show: "title" }];
  if (top.length === 0) return steps;
  let t = 3.5;
  for (const s of top.slice(2).reverse()) { steps.push({ at: t, show: "place", place: s.rank }); t += 5.5; }
  if (top.length > 1) { steps.push({ at: t, show: "duel" }, { at: t + 8, show: "wave" }, { at: t + 9.6, show: "cross" }); t += 12.6; }
  steps.push({ at: t, show: "champion" }, { at: t + 4, show: "party" });
  return steps;
}

export function Finale({ view, fresh, engine, sound }: { view: ScreenView; fresh: boolean; engine: RefObject<WaterEngine | null>; sound: boolean }) {
  const top = useMemo(() => (view.standings ?? []).filter((s) => s.rank <= 5 && s.total > 0).sort((a, b) => a.rank - b.rank), [view.standings]);
  const steps = useMemo(() => script(top), [top]);
  const over = view.phase === "finished", still = fresh || over;
  const beat = useBeat(steps.slice(1).map((s) => s.at), still);
  const step = steps[over ? steps.length - 1 : Math.min(beat, steps.length - 1)];
  useEffect(() => {
    if (step.show === "wave" && !still) engine.current?.sweep();
    if (!sound || still) return;
    if (step.show === "wave") play("wave");
    if (step.show === "champion") play("win");
    if (step.show === "place") play("drop", 0.8);
  }, [step, engine, sound, still]);

  if (top.length === 0) return <div className="centre"><h1 className="mascot">Cảm ơn tất cả các bàn!</h1></div>;
  const won = step.show === "champion" || step.show === "party", race = step.show === "duel" || step.show === "wave" || step.show === "cross";
  const hero = won ? top[0] : step.show === "place" ? top.find((t) => t.rank === step.place)! : null;
  const rise = { initial: still ? false as const : { opacity: 0, y: "14%" }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, transition: { duration: 0.3 } }, transition: { duration: 0.8, ease: [0.16, 1, 0.3, 1] as const } };
  return (
    <div className="final">
      <AnimatePresence mode="popLayout">
        {step.show === "title" && <motion.div key="title" className="centre" {...rise}><p className="sub">Sau 5 vòng</p><h1 className="mascot">Kết quả chung cuộc</h1></motion.div>}
        {race && <motion.div key="duel" className="duel" {...rise}><Duel top={top} show={step.show} /></motion.div>}
        {hero && (
          <motion.div key={`h${hero.rank}`} className={won ? "headline champion" : "headline"} {...rise}>
            <h1 style={{ fontSize: `calc(var(--u) * ${fit(won ? `${hero.name} vô địch!` : `Hạng ${hero.rank}: ${hero.name}`, 158, won ? 15 : 12, 6)})` }}>{won ? `${hero.name} vô địch!` : `Hạng ${hero.rank}: ${hero.name}`}</h1>
            {won ? <motion.p initial={false} animate={{ opacity: step.show === "party" ? 1 : 0 }} transition={{ duration: 0.7 }}>Cả bàn cùng thắng!</motion.p> : <p className="num">{points(hero.total)} điểm</p>}
          </motion.div>
        )}
      </AnimatePresence>
      {hero && <Podium top={top} still={still} champion={won} scale={won ? 0.82 : 0.92} shown={(place) => won || place >= hero.rank} />}
    </div>
  );
}

/** Two boats in table order, neck and neck, so nothing gives the winner away before the wave. */
function Duel({ top, show }: { top: Standing[]; show: Step["show"] }) {
  const u = useUnit();
  const two = top.slice(0, 2).sort((a, b) => a.table_no - b.table_no);
  return (
    <>
      <h2>Bàn nào sẽ về nhất?</h2>
      <FinishLine x={140} top={14} height={82} />
      {two.map((t, i) => {
        const lead = i === 0 ? [44, 72, 88, 98, 107] : [44, 66, 92, 95, 107], first = t.rank === 1;
        return (
          <div key={t.table_no} className="duel-lane" style={{ top: `calc(var(--u) * ${19 + i * 38})` }}>
            <p style={{ fontSize: `calc(var(--u) * ${fit(t.name, 40, 11, 5)})` }}>{t.name}</p>
            <motion.div className="float" initial={{ x: 44 * u }}
              animate={{ x: show === "cross" ? (first ? 146 : 126) * u : lead.map((v) => v * u) }}
              transition={show === "cross" ? { duration: first ? 1.5 : 1.9, ease: [0.4, 0, 0.2, 1] } : { duration: 7.6, times: [0, 0.3, 0.58, 0.8, 1], ease: "easeInOut" }}>
              <Boat no={t.table_no} size={32} streak={4} racing />
            </motion.div>
            <div className="water-lane"><Swell kind={i ? "a" : "b"} seconds={5.5 - i} tile={96} /></div>
          </div>
        );
      })}
    </>
  );
}
