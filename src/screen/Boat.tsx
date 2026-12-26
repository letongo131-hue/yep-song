// Boats, waves and water strips for the race. The pictures are rendered by tools/render_art.py.
import azure from "../art/boat-azure.webp";
import royal from "../art/boat-royal.webp";
import aqua from "../art/boat-aqua.webp";
import violet from "../art/boat-violet.webp";
import golden from "../art/boat-gold.webp";
import wave1 from "../art/wave-1.webp";
import wave2 from "../art/wave-2.webp";
import wave3 from "../art/wave-3.webp";
import swellA from "../art/swell-a.webp";
import swellB from "../art/swell-b.webp";
import finish from "../art/finish.webp";
import step1 from "../art/step-1.webp";
import step2 from "../art/step-2.webp";
import step3 from "../art/step-3.webp";
import step4 from "../art/step-4.webp";
import step5 from "../art/step-5.webp";

const TINTS = [azure, royal, aqua, violet], WAVES = [wave1, wave1, wave2, wave3];
export const STEPS: Record<number, string> = { 1: step1, 2: step2, 3: step3, 4: step4, 5: step5 };

let warmed = false;
/** Loads and decodes the pictures early, so none of them pops in during the race. */
export function warmArt() {
  if (warmed) return;
  warmed = true;
  for (const src of [...TINTS, golden, ...WAVES, swellA, swellB, finish, ...Object.values(STEPS)]) { const i = new Image(); i.src = src; void i.decode?.().catch(() => {}); }
}

type BoatProps = { no: number; size: number; streak?: number; glow?: boolean; winner?: boolean; racing?: boolean };
/** A silk-sailed boat with its table number on the sail. While racing, its wave grows with the streak. `size` is its height in units. */
export function Boat({ no, size, streak = 0, glow = false, winner = false, racing = false }: BoatProps) {
  const level = Math.min(3, Math.max(0, streak - 1));
  return (
    <div className={`boat${glow ? " glow" : ""}${winner ? " winner" : ""}`} style={{ ["--s" as string]: size }}>
      {racing && <img key={level} className={`wave wave-${level}`} src={WAVES[level]} alt="" />}
      <div className="hull">
        <img src={winner ? golden : TINTS[no % 4]} alt="" />
        <b className="num">{no}</b>
      </div>
    </div>
  );
}

/** Water that slides past, in front of the boats. */
export const Swell = ({ kind, seconds, tile }: { kind: "a" | "b"; seconds: number; tile: number }) => (
  <i className="swell" style={{ backgroundImage: `url(${kind === "a" ? swellA : swellB})`, ["--t" as string]: tile, animationDuration: `${seconds}s` }} />
);

export const FinishLine = ({ x, top, height }: { x: number; top: number; height: number }) => (
  <div className="finish" style={{ left: `calc(var(--u) * ${x})`, top: `calc(var(--u) * ${top})`, height: `calc(var(--u) * ${height})` }}><img src={finish} alt="" /></div>
);

export function Spray({ show }: { show: boolean }) {
  if (!show) return null;
  return <div className="spray" aria-hidden="true">{Array.from({ length: 18 }, (_, i) => <i key={i} className={i % 3 === 0 ? "gold" : ""} style={{ ["--a" as string]: `${-172 + i * 9.6 + (i % 3) * 4}deg`, ["--d" as string]: `${9 + ((i * 5) % 11)}`, ["--z" as string]: `${0.7 + (i % 4) * 0.28}`, animationDelay: `${(i % 5) * 40}ms` }} />)}</div>;
}
