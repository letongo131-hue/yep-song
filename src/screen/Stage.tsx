// Draws one server state. The audience page feeds it live; the host console uses it as a preview.
import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { guessClock, useServerNow } from "../lib/live";
import type { ScreenView } from "../lib/types";
import { CALM, formOf } from "./water/forms";
import { Water, type WaterEngine, type WaterSettings } from "./water/Water";
import { UnitProvider, useMeasuredUnit } from "./unit";
import { play } from "./sound";
import { Attendance } from "./Attendance";
import { Guessing } from "./Guessing";
import { Reveal } from "./Reveal";
import { WaveRace } from "./WaveRace";
import { Finale } from "./Finale";
import { LotoScreen } from "../loto/Screen";
import { warmArt } from "./Boat";

type Props = { view: ScreenView | null; now: () => number; fresh: boolean; online: boolean; sound?: boolean };

function water(v: ScreenView | null): WaterSettings {
  const base = { form: v ? formOf(v.round_no) : CALM, clarity: 0.15, part: 0, night: 0, figure: 0, still: false };
  if (!v) return base;
  if (v.active_game === "loto") return { ...base, form: CALM, clarity: 0.35 };
  const clarity = v.hint2 ? 0.55 : v.hint1 ? 0.35 : 0.15;
  switch (v.phase) {
    case "guessing": return { ...base, clarity, figure: 1 };
    case "locked": return { ...base, clarity, figure: 1, still: true };
    case "revealed": return { ...base, clarity, part: 1 };
    case "leaderboard": case "finale": case "finished": return { ...base, night: 1 };
    case "waiting": case "lobby": return { ...base, form: CALM, night: v.phase === "lobby" ? 0.45 : 0 };
    default: return base;
  }
}

export function Stage({ view, now, fresh, online, sound = false }: Props) {
  const box = useRef<HTMLDivElement>(null), engine = useRef<WaterEngine | null>(null);
  const u = useMeasuredUnit(box);
  useCues(view, now, fresh, sound);
  useEffect(warmArt, []);
  const phase = view?.phase ?? "waiting";
  // The figure and the timer stay in place from guessing to locked.
  const loto = view?.active_game === "loto" ? view.loto : null;
  const scene = loto ? "loto" : phase === "locked" ? "guessing" : phase === "finished" ? "finale" : phase;
  return (
    <div className="stage" ref={box}>
      <UnitProvider value={u}>
        <Water settings={water(view)} mascot={view?.mascot_image_url ?? null} engine={engine} />
        <AnimatePresence mode="popLayout">
          <motion.div className="frame" key={loto ? "loto" : `${scene}-${view?.round_no ?? 0}`}
            initial={{ opacity: fresh ? 1 : 0 }} animate={{ opacity: 1, transition: { duration: 0.6, ease: [0.16, 1, 0.3, 1] } }} exit={{ opacity: 0, transition: { duration: 0.3 } }}>
            {view && loto && <LotoScreen loto={loto} tables={view.tables_total} engine={engine} sound={sound} />}
            {view && scene === "lobby" && <Attendance view={view} engine={engine} />}
            {scene === "waiting" && <Waiting />}
            {view && scene === "performing" && <Performing view={view} />}
            {view && scene === "guessing" && <Guessing view={view} now={now} engine={engine} sound={sound} />}
            {view && scene === "revealed" && <Reveal view={view} fresh={fresh} />}
            {view && scene === "leaderboard" && <WaveRace view={view} fresh={fresh} engine={engine} sound={sound} />}
            {view && scene === "finale" && <Finale view={view} fresh={fresh} engine={engine} sound={sound} />}
          </motion.div>
        </AnimatePresence>
        {!online && <i className="lost" />}
      </UnitProvider>
    </div>
  );
}

const Waiting = () => (
  <div className="centre">
    <h1 className="title">Sóng</h1>
    <p className="sub">Chuẩn bị điểm danh</p>
  </div>
);

const Performing = ({ view }: { view: ScreenView }) => (
  <div className="centre">
    <p className="sub">Vòng {view.round_no}</p>
    <h1 className="mascot">{view.mascot_name}</h1>
  </div>
);

/** Sounds that belong to a change of state. */
function useCues(view: ScreenView | null, now: () => number, fresh: boolean, sound: boolean) {
  const t = useServerNow(now, 100, sound && view?.phase === "guessing");
  const clock = view ? guessClock(view, t) : null;
  const second = clock?.stage === "open" && clock.left <= 10_000 ? Math.ceil(clock.left / 1000) : 0;
  useEffect(() => { if (sound && second > 0) play("tick", 0.7); }, [second, sound]);
  const phase = view?.active_game === "loto" ? undefined : view?.phase;
  useEffect(() => {
    if (!sound || fresh) return;
    if (phase === "locked") play("lock");
    if (phase === "revealed") play("reveal");
  }, [phase, sound, fresh]);
}
