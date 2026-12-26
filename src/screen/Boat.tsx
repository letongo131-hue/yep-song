/** A folded paper boat with a lantern. The wake grows with the streak: ripple, wave, tsunami. */
export function Boat({ streak = 0, glow = false }: { streak?: number; glow?: boolean }) {
  const wake = Math.min(3, Math.max(0, streak - 1));
  return (
    <div className={`boat wake-${wake}${glow ? " glow" : ""}`}>
      <svg className="wake" viewBox="0 0 200 100" aria-hidden="true">
        {wake >= 3 && <path className="w3" d="M0 92 C30 88 48 60 78 34 C98 16 124 10 142 24 C124 22 116 34 122 46 C130 64 164 82 200 86 L200 100 L0 100 Z" />}
        {wake >= 2 && <path className="w2" d="M0 94 C40 90 62 60 98 56 C118 54 128 62 124 70 C146 82 172 88 200 90 L200 100 L0 100 Z" />}
        {wake >= 1 && <path className="w1" d="M10 95 C50 84 82 82 112 84 C142 86 172 92 200 93 L200 100 L10 100 Z" />}
      </svg>
      <svg className="hull" viewBox="0 0 160 110" aria-hidden="true">
        <path d="M80 8 L118 66 L42 66 Z" fill="#ffffff" /><path d="M80 8 L80 66 L42 66 Z" fill="#cfe9e8" />
        <path d="M4 52 L42 66 L118 66 L156 52 L128 100 L32 100 Z" fill="#e9fbf8" /><path d="M4 52 L42 66 L32 100 Z" fill="#bcdcdc" /><path d="M42 66 L118 66 L80 84 Z" fill="#a5cdd0" />
        <circle className="lamp" cx="80" cy="46" r="9" fill="#ff9f45" />
      </svg>
    </div>
  );
}

export function Spray({ show }: { show: boolean }) {
  if (!show) return null;
  return <div className="spray" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ ["--a" as string]: `${-160 + i * 13 + (i % 3) * 5}deg`, ["--d" as string]: `${7 + ((i * 5) % 7)}`, animationDelay: `${(i % 4) * 35}ms` }} />)}</div>;
}
