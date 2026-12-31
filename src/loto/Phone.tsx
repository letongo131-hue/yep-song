// The table's ticket. The captain marks numbers by hand; the server alone decides who has won.
import { useEffect, useState } from "react";
import type { LotoView } from "../lib/types";
import { Silk } from "../player/look";
import { useMarks } from "./marks";
import { grid } from "./grid";
import "./phone.css";

type Props = { table: number; name: string; loto: LotoView & { rows: number[][] }; online: boolean };

export function LotoPhone({ table, name, loto, online }: Props) {
  const [marks, toggle] = useMarks(`${loto.run}-${table}`);
  const [board, setBoard] = useState(false);
  const [seen, setSeen] = useState<number | null>(null);        // the win whose celebration was closed
  const { calls, winners, phase, rows } = loto;
  const last = calls.at(-1), before = calls.slice(-5, -1).reverse();
  const mine = winners.find((w) => w.table_no === table);
  const now = winners.filter((w) => w.seq === calls.length);     // who won on the latest number
  const open = phase === "playing" || phase === "won";
  const party = mine !== undefined && phase === "won" && mine.seq === calls.length && seen !== mine.seq;
  const wait = useWaiting(rows, marks, calls);

  const message = !online ? "Đang kết nối lại…"
    : rows.length === 0 ? "Bàn này chưa có phiếu. Báo ban tổ chức nhé."
    : phase === "ready" ? "Lô tô! Chờ MC bắt đầu nhé."
    : phase === "closed" ? (mine ? "KINH! Bàn mình đã thắng!" : winners.length ? `Chúc mừng ${winners.map((w) => w.name).join(", ")}!` : "Trò chơi đã kết thúc.")
    : phase === "won" && mine && now.includes(mine) ? (now.length > 1 ? "KINH! Bàn mình đồng giải!" : "KINH! Bàn mình thắng rồi!")
    : phase === "won" && now.length > 0 ? `KINH! ${now.map((w) => w.name).join(", ")} thắng!`
    : wait;

  return (
    <div className="loto app busy">
      <Silk />
      <header>
        <div className="info" role="status">
          {message ? <p className="message">{message}</p> : <><p className="name">{name}</p><p className="before num">{before.join(" · ")}</p></>}
        </div>
        {last !== undefined && <b className="last num" key={calls.length}>{last}</b>}
        <button className="all" onClick={() => setBoard(true)}>1–{loto.max}</button>
      </header>
      <div className="ticket">
        {[0, 3, 6].map((from) => (
          <div className="block" key={from}>
            {rows.slice(from, from + 3).map((row, r) => grid(row, loto.max).map((n, c) => {
              if (n === null) return <i key={`${r}-${c}`} />;
              const on = marks.has(n), won = mine?.row_no === from + r + 1;
              return <button key={`${r}-${c}`} className={`num${on ? " on" : ""}${won ? " won" : ""}`} aria-pressed={on} disabled={!open} onClick={() => toggle(n)}>{n}</button>;
            }))}
          </div>
        ))}
      </div>
      {party && (
        <button className="party" onClick={() => setSeen(mine.seq)}>
          <span className="kinh">KINH!</span>
          <span className="lead">{now.length > 1 ? "Bàn mình đồng giải!" : "Bàn mình thắng rồi!"}</span>
          <span className="five num">{mine.numbers.map((n) => <b key={n}>{n}</b>)}</span>
          <span className="weak">Chạm để xem lại phiếu</span>
        </button>
      )}
      {board && (
        <div className="board" role="dialog" aria-label="Các số đã gọi">
          <div className="board-head"><p>Đã gọi <b className="num">{calls.length}</b> số</p><button className="quiet" autoFocus onClick={() => setBoard(false)}>Đóng</button></div>
          <ol className="num" style={{ gridTemplate: `repeat(10, minmax(0, 1fr)) / repeat(${loto.max === 90 ? 9 : Math.ceil(loto.max / 10)}, minmax(0, 1fr))` }}>{Array.from({ length: loto.max }, (_, i) => <li key={i} className={i + 1 === last ? "in new" : calls.includes(i + 1) ? "in" : ""}>{i + 1}</li>)}</ol>
        </div>
      )}
    </div>
  );
}

/** A row the captain has fully marked while one of its numbers is not on the big screen yet. */
function useWaiting(rows: number[][], marks: Set<number>, calls: number[]): string | null {
  const row = rows.find((r) => r.every((n) => marks.has(n)) && r.some((n) => !calls.includes(n)));
  const missing = row?.filter((n) => !calls.includes(n)) ?? [], key = missing.join(", ");
  const [since, setSince] = useState({ key: "", at: 0 });
  useEffect(() => { if (since.key !== key) setSince({ key, at: calls.length }); }, [key, since.key, calls.length]);
  if (!key) return null;
  return since.key === key && calls.length >= since.at + 2 ? `Số ${key} chưa được gọi. Kiểm tra lại nhé.` : `Chờ số ${key} lên màn hình…`;
}
