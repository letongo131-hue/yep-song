import { useEffect, useMemo, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { points } from "../lib/format";
import type { ScreenView, Standing } from "../lib/types";
import type { WaterEngine } from "./water/Water";
import { Boat, Spray } from "./Boat";
import { fit, useBeat } from "./unit";
import { play } from "./sound";

type Step = { at: number; show: "title" | "place" | "duel" | "wave" | "winner" | "party"; table?: Standing };

/** Places 5 to 3 one by one, two boats side by side, one wave, then the winner. Shorter when fewer tables scored. */
function script(top: Standing[]): Step[] {
  const steps: Step[] = [{ at: 0, show: "title" }];
  if (top.length === 0) return steps;
  let t = 4;
  for (const table of top.slice(2).reverse()) { steps.push({ at: t, show: "place", table }); t += 6; }
  if (top.length > 1) { steps.push({ at: t, show: "duel" }); t += 7; }
  steps.push({ at: t, show: "wave" }, { at: t + 2, show: "winner", table: top[0] }, { at: t + 7, show: "party", table: top[0] });
  return steps;
}

export function Finale({ view, fresh, engine, sound }: { view: ScreenView; fresh: boolean; engine: RefObject<WaterEngine | null>; sound: boolean }) {
  const top = useMemo(() => (view.standings ?? []).filter((s) => s.rank <= 5 && s.total > 0), [view.standings]);
  const steps = useMemo(() => script(top), [top]);
  const beat = useBeat(steps.slice(1).map((s) => s.at), fresh || view.phase === "finished");
  const at = view.phase === "finished" ? steps.length - 1 : Math.min(beat, steps.length - 1);
  const step = steps[at];
  useEffect(() => {
    if (step.show === "wave") { engine.current?.sweep(); if (sound && !fresh) play("wave"); }
    if (step.show === "winner" && sound && !fresh) play("win");
    if (step.show === "place" && sound && !fresh) play("drop", 0.8);
  }, [step, engine, sound, fresh]);

  if (top.length === 0) return <div className="centre"><h1 className="mascot">Cảm ơn tất cả các bàn!</h1></div>;
  // Side by side in table order, so the layout does not give the winner away.
  const duel = top.slice(0, 2).sort((a, b) => a.table_no - b.table_no);
  const won = step.show === "winner" || step.show === "party";
  const key = step.show === "wave" ? (top.length > 1 ? "duel" : "title") : won ? "winner" : step.show === "place" ? `p${step.table!.rank}` : step.show;
  return (
    <AnimatePresence mode="popLayout">
      <motion.div key={key} className="finale" initial={fresh ? false : { opacity: 0, y: "7%" }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.35 } }}
        transition={{ type: "spring", stiffness: 60, damping: 14 }}>
        {key === "title" && <><p className="sub">Sau 5 vòng</p><h1 className="mascot">Kết quả chung cuộc</h1></>}
        {step.show === "place" && step.table && (
          <><p className="rank">Hạng {step.table.rank}</p><Boat streak={2} /><Name t={step.table} max={17} /><p className="sum num">{points(step.table.total)}</p></>
        )}
        {key === "duel" && (
          <><p className="rank">Bàn nào sẽ về nhất?</p>
            <div className="duel">{duel.map((t) => <div key={t.table_no}><Boat streak={3} /><Name t={t} max={13} width={70} /></div>)}</div></>
        )}
        {won && step.table && (
          <><div className="winner-boat"><Boat streak={4} glow /><Spray show={!fresh} /></div><Name t={step.table} max={24} /><p className="sum num">{points(step.table.total)}</p>
            <motion.p className="together" initial={false} animate={{ opacity: step.show === "party" ? 1 : 0 }} transition={{ duration: 0.7 }}>Cả bàn cùng thắng!</motion.p></>
        )}
      </motion.div>
    </AnimatePresence>
  );
}

const Name = ({ t, max, width = 155 }: { t: Standing; max: number; width?: number }) => <h1 className="team" style={{ fontSize: `calc(var(--u) * ${fit(t.name, width, max, 6)})` }}>{t.name}</h1>;
