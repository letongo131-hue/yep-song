import { useEffect, useRef, type RefObject } from "react";
import type { ScreenView } from "../lib/types";
import type { WaterEngine } from "./water/Water";
import { WIDTH } from "./unit";

const COLS = 10;
const list = (n: number[]) => `Bàn ${n.join(", ")}`;

export function Attendance({ view, engine }: { view: ScreenView; engine: RefObject<WaterEngine | null> }) {
  const tables = view.attendance ?? [];
  const missing = tables.filter((t) => !t.joined).map((t) => t.table_no);
  const lost = tables.filter((t) => t.joined && !t.online).map((t) => t.table_no);
  const full = tables.length > 0 && missing.length === 0;
  const grid = useRef<HTMLOListElement>(null), before = useRef<Set<number> | null>(null);

  useEffect(() => {
    const joined = new Set(tables.filter((t) => t.joined).map((t) => t.table_no));
    const old = before.current;
    before.current = joined;
    if (!old) return;
    tables.forEach((t, i) => {
      const tile = grid.current?.children[i] as HTMLElement | undefined, stage = tile?.closest(".stage");
      if (!joined.has(t.table_no) || old.has(t.table_no) || !tile || !stage) return;
      const a = tile.getBoundingClientRect(), b = stage.getBoundingClientRect();
      engine.current?.drop((a.left + a.width / 2 - b.left - b.width / 2) / b.height, -(a.top + a.height / 2 - b.top - b.height / 2) / b.height, 1.2);
    });
  }, [tables, engine]);

  const rows = Math.max(1, Math.ceil(tables.length / COLS));
  return (
    <div className={full ? "attendance full" : "attendance"}>
      <h1>{full ? `Đủ ${tables.length} bàn!` : <><b className="num">{view.joined_count}/{view.tables_total}</b> bàn đã điểm danh</>}</h1>
      <ol ref={grid} style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)`, width: `calc(var(--u) * ${WIDTH * 0.9})` }}>
        {tables.map((t) => (
          <li key={t.table_no} className={!t.joined ? "dark" : t.online ? "lit" : "dim"}>
            <span className="num">{t.table_no}</span>
          </li>
        ))}
      </ol>
      <div className="calls">
        {missing.length > 0 && missing.length <= 10 && <p className="missing">Còn thiếu: {list(missing)}</p>}
        {lost.length > 0 && <p>{lost.length <= 8 ? `Mất kết nối: ${list(lost)}` : `${lost.length} bàn mất kết nối`}</p>}
      </div>
    </div>
  );
}
