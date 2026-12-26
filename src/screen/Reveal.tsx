import { motion } from "motion/react";
import type { ScreenView } from "../lib/types";
import { fit } from "./unit";

export function Reveal({ view, fresh }: { view: ScreenView; fresh: boolean }) {
  const s = view.singer, n = view.correct_tables?.length ?? 0;
  const rise = (delay: number) => ({
    initial: fresh ? false as const : { opacity: 0, y: "18%" }, animate: { opacity: 1, y: 0 }, transition: { delay, duration: 0.9, ease: [0.16, 1, 0.3, 1] as const },
  });
  return (
    <div className="centre reveal">
      {s?.photo_url && <motion.img src={s.photo_url} alt="" {...rise(1)} onError={(e) => { e.currentTarget.style.display = "none"; }} />}
      <motion.h1 {...rise(1.1)} style={{ fontSize: `calc(var(--u) * ${fit(s?.name ?? "", 150, s?.photo_url ? 13 : 17, 7)})` }}>{s?.name}</motion.h1>
      {s?.dept && <motion.p className="dept" {...rise(1.25)}>{s.dept}</motion.p>}
      <motion.p className="right" {...rise(2.4)}>{n === 0 ? "Chưa bàn nào đoán đúng" : <><b className="num">{n}</b> bàn đoán đúng</>}</motion.p>
    </div>
  );
}
