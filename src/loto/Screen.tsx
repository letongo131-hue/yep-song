// Lô tô on the big screen. Display only: the host types each number, the server finds the winner.
import { useEffect, useRef, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { LotoWinner, ScreenView } from "../lib/types";
import type { WaterEngine } from "../screen/water/Water";
import { Boat, Spray } from "../screen/Boat";
import { fit } from "../screen/unit";
import { play } from "../screen/sound";
import "./screen.css";

type Props = { loto: NonNullable<ScreenView["loto"]>; tables: number; engine: RefObject<WaterEngine | null>; sound: boolean };
const EASE = [0.16, 1, 0.3, 1] as const;

export function LotoScreen({ loto, tables, engine, sound }: Props) {
  const { phase, calls, winners } = loto;
  const now = winners.filter((w) => w.seq === calls.length);
  // What was already there when the page opened appears without its entrance.
  const mounted = useRef({ calls: calls.length, phase });
  const old = mounted.current.calls === calls.length && mounted.current.phase === phase;
  useEffect(() => { if (!old) mounted.current = { calls: -1, phase }; }, [old, phase]);

  const count = useRef(calls.length);
  useEffect(() => {
    const more = calls.length > count.current;
    count.current = calls.length;
    if (!more) return;
    if (phase === "won") { engine.current?.sweep(); if (sound) { play("wave"); play("win"); } }
    else { engine.current?.drop(-0.45, 0.1, 1.2); if (sound) play("drop", 0.8); }
  }, [calls.length, phase, engine, sound]);

  const scene = phase === "won" ? `won-${calls.length}` : phase;
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.div className="loto-scene" key={scene} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.45, ease: EASE } }} exit={{ opacity: 0, transition: { duration: 0.25 } }}>
        {phase === "ready" && (
          <div className="centre">
            <h1 className="title">Lô tô</h1>
            <p className="sub">Đủ 5 số một hàng ngang là thắng</p>
            <p className="tables">{tables} bàn cùng chơi</p>
          </div>
        )}
        {phase === "playing" && <Playing max={loto.max} calls={calls} near={loto.near} still={old} />}
        {phase === "won" && <Won winners={now} still={old} />}
        {phase === "closed" && <Closed winners={winners} />}
      </motion.div>
    </AnimatePresence>
  );
}

function Playing({ max, calls, near, still }: { max: number; calls: number[]; near: number; still: boolean }) {
  const last = calls.at(-1), before = calls.slice(-6, -1).reverse();
  return (
    <div className="loto-play">
      <div className="loto-now">
        {last === undefined ? <p className="start">Chờ số đầu tiên…</p> : (
          <motion.b className="loto-ball num" key={calls.length} initial={still ? false : { scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 17 }}>{last}</motion.b>
        )}
        <ol className="before num">{before.map((n) => <li key={n}>{n}</li>)}</ol>
        <p className="count">Đã gọi <b className="num">{calls.length}</b> số</p>
        <p className="near">{near > 0 && <><b className="num">{near}</b> bàn đang chờ 1 số!</>}</p>
      </div>
      <ol className={max <= 60 ? "loto-board big num" : "loto-board num"} style={{ gridTemplateRows: `repeat(${Math.ceil(max / 10)}, 1fr)` }}>
        {Array.from({ length: max }, (_, i) => <li key={i} className={i + 1 === last ? "in new" : calls.includes(i + 1) ? "in" : ""}><span>{i + 1}</span></li>)}
      </ol>
    </div>
  );
}

function Won({ winners, still }: { winners: LotoWinner[]; still: boolean }) {
  const many = winners.length > 1, show = winners.slice(0, 3);
  const names = winners.map((w) => w.name).join(many && winners.length === 2 ? " và " : ", ");
  return (
    <div className="loto-won">
      <Confetti />
      <motion.h1 className="kinh" initial={still ? false : { scale: 2.2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 190, damping: 14 }}>KINH!</motion.h1>
      <motion.h2 initial={still ? false : { opacity: 0, y: "30%" }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: still ? 0 : 0.35, ease: EASE }}
        style={{ fontSize: `calc(var(--u) * ${fit(`${names} ${many ? "đồng giải!" : "thắng rồi!"}`, 160, many ? 13 : 17, 5)})` }}>{names} {many ? "đồng giải!" : "thắng rồi!"}</motion.h2>
      <div className={many ? "loto-rows many" : "loto-rows"}>
        {show.map((w) => (
          <div className="loto-row" key={w.table_no}>
            <div className="loto-boat"><Boat no={w.table_no} size={many ? 20 : 31} glow winner /><Spray show={!still} /></div>
            <ol className="num">{w.numbers.map((n, i) => (
              <li key={n}><motion.i initial={still ? false : { opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: still ? 0 : 1 + i * 0.35, type: "spring", stiffness: 300, damping: 16 }} /><span>{n}</span></li>
            ))}</ol>
          </div>
        ))}
      </div>
    </div>
  );
}

function Closed({ winners }: { winners: LotoWinner[] }) {
  if (winners.length === 0) return <div className="centre"><h1 className="mascot">Cảm ơn tất cả các bàn!</h1></div>;
  if (winners.length === 1) return <Won winners={winners} still />;
  return (
    <div className="centre loto-list"><Confetti />
      <p className="sub">Chúc mừng các bàn thắng Lô tô!</p>
      <ul style={{ ["--n" as string]: winners.length > 8 ? 5.5 : winners.length > 4 ? 8 : 14 }}>{winners.map((w) => <li key={w.table_no}>{w.name}</li>)}</ul>
    </div>
  );
}

const PIECES = Array.from({ length: 42 }, (_, i) => ({ x: (i * 37) % 100, d: 4 + ((i * 7) % 30) / 10, w: -((i * 13) % 60) / 10, s: 1.4 + (i % 4) * 0.5, c: ["#ffd76a", "#ffffff", "#ff8fa3", "#ffb52e"][i % 4] }));
const Confetti = () => (
  <div className="confetti" aria-hidden="true">
    {PIECES.map((p, i) => <i key={i} style={{ left: `${p.x}%`, background: p.c, width: `calc(var(--u) * ${p.s})`, height: `calc(var(--u) * ${p.s * 1.6})`, animationDuration: `${p.d}s`, animationDelay: `${p.w}s` }} />)}
  </div>
);
