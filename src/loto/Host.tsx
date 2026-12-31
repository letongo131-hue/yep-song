// The host's side of Lô tô, and the switch between the two games.
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { Live } from "../lib/live";
import type { Game, HostState } from "../lib/types";
import { Stage } from "../screen/Stage";
import { CopyLink, TableDialog, Tables } from "../host/Console";
import { Confirm, site, type Ask } from "../host/ui";
import { explainLoto, loto as db, type LotoTable } from "./api";
import { grid } from "./grid";
import { MAX, ticketRows } from "./tickets";
import "./host.css";

/** Both games keep their own data, so switching never deletes anything. Hidden until migration 0003 has run. */
export function GameSwitch({ s, refresh }: { s: HostState; refresh: () => Promise<void> }) {
  const [ask, setAsk] = useState<Ask | null>(null), [note, setNote] = useState("");
  const { active_game: game, ended, phase } = s.screen;
  if (!game) return null;
  const run = async (f: () => Promise<{ ok: boolean; error?: string }>) => {
    setNote("");
    try { const r = await f(); if (!r.ok) setNote(explainLoto(r.error)); } catch (e) { setNote(explainLoto(e)); }
    await refresh();
  };
  const go = async (to: Game) => {
    if (to === "loto") { const bad = await loadTickets(s); if (bad) return { ok: false, error: bad }; }
    return db.setGame(to);
  };
  const change = (to: Game) => setAsk({
    title: to === "loto" ? "Chuyển sang Lô tô?" : "Chuyển sang Ca sĩ mặt nạ?", yes: "Chuyển", run: () => run(() => go(to)),
    body: <p>Màn hình lớn và điện thoại các bàn sẽ đổi ngay. Điểm, số đã gọi và danh sách nhân viên được giữ nguyên, các bàn không phải quét lại mã.</p>,
  });
  const end: Ask = {
    title: "Kết thúc sự kiện?", yes: "Kết thúc sự kiện", danger: true, run: () => run(() => db.endEvent(true)),
    body: <>{phase !== "finished" && <p><b>Ca sĩ mặt nạ chưa kết thúc.</b> Nếu còn chơi tiếp, hãy bấm Quay lại.</p>}<p>Tất cả điện thoại sẽ đăng xuất. Chỉ bấm khi cả hai trò chơi đã xong.</p></>,
  };
  const again: Ask = {
    title: "Mở lại sự kiện?", yes: "Mở lại", run: () => run(() => db.endEvent(false)),
    body: <p>Điểm và kết quả được giữ nguyên. Mỗi bàn cần quét lại mã QR để đăng nhập.</p>,
  };
  return (
    <div className="games">
      <div role="group" aria-label="Trò chơi đang mở">
        <button aria-pressed={game === "song"} onClick={() => game !== "song" && change("song")}>Ca sĩ mặt nạ</button>
        <button aria-pressed={game === "loto"} onClick={() => game !== "loto" && change("loto")}>Lô tô</button>
      </div>
      {note && <p className="error" role="alert">{note}</p>}
      <span className="gap" />
      {ended ? <><p className="error">Sự kiện đã kết thúc, điện thoại đã đăng xuất.</p><button onClick={() => setAsk(again)}>Mở lại sự kiện</button></>
        : <button onClick={() => setAsk(end)}>Kết thúc sự kiện</button>}
      {ask && <Confirm ask={ask} onClose={() => setAsk(null)} />}
    </div>
  );
}

/** Puts the official tickets in the database. A game already running keeps the ones it has. */
async function loadTickets(s: HostState): Promise<string | null> {
  const rows = ticketRows(s.tables);
  if (!rows) return "NEEDS_54_TABLES";
  const r = await db.load(rows, MAX);
  return r.ok || r.error === "NOT_ALLOWED" ? null : r.error;
}

export function LotoConsole({ s, live, fresh }: { s: HostState; live: Live<HostState>; fresh: boolean }) {
  const l = s.screen.loto!;
  const { phase, calls, winners, version } = l;
  const [busy, setBusy] = useState(false), [note, setNote] = useState(""), [typed, setTyped] = useState("");
  const [ask, setAsk] = useState<Ask | null>(null), [open, setOpen] = useState<number | null>(null);
  const [tickets, setTickets] = useState<LotoTable[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const box = useRef<HTMLInputElement>(null);
  const now = winners.filter((w) => w.seq === calls.length);

  useEffect(() => {
    let alive = true, timer: ReturnType<typeof setTimeout>;
    const load = () => db.state().then((r) => { if (alive) setTickets(r.tickets); }).catch(() => { if (alive) timer = setTimeout(load, 1500); });
    void load();
    return () => { alive = false; clearTimeout(timer); };
  }, [version, l.run]);
  useEffect(() => { if (phase === "playing" && !busy && !ask && open === null) box.current?.focus(); }, [phase, busy, ask, open]);

  const run = async (f: () => Promise<{ ok: boolean; error?: string }>) => {
    if (busy) return;
    setBusy(true); setNote("");
    try { const r = await f(); if (!r.ok) setNote(explainLoto(r.error)); } catch (e) { setNote(explainLoto(e)); }
    await live.refresh();
    setBusy(false);
  };
  const call = (n: number) => {
    setTyped("");
    if (!Number.isInteger(n) || n < 1 || n > l.max) { setNote(`Số phải từ 1 đến ${l.max}.`); return; }
    if (calls.includes(n)) { setNote(`Số ${n} đã gọi rồi.`); return; }
    void run(() => db.call(n, version));
  };
  const submit = (e: FormEvent) => { e.preventDefault(); if (typed) call(Number(typed)); };
  const undo = () => {
    const go = () => run(() => db.undo(version));
    if (now.length === 0) { void go(); return; }
    setAsk({ title: `Hoàn tác số ${calls.at(-1)}?`, yes: "Hoàn tác", danger: true, run: go, body: <p>{now.map((w) => w.name).join(", ")} sẽ không còn là bàn thắng, và màn hình lớn quay lại lúc trước số này.</p> });
  };
  const reset: Ask = {
    title: "Chơi lại Lô tô từ đầu?", yes: "Xoá và chơi lại", danger: true, run: () => run(db.reset),
    body: <p>Xoá {calls.length} số đã gọi và {winners.length} bàn thắng. Phiếu của các bàn, đăng nhập và điểm Ca sĩ mặt nạ được giữ nguyên.</p>,
  };
  const close = () => {
    const go = () => run(() => db.close(version));
    if (phase === "won") { void go(); return; }
    setAsk({ title: "Kết thúc Lô tô?", yes: "Kết thúc", run: go, body: <p>{winners.length ? "Màn hình lớn sẽ hiện các bàn thắng." : "Chưa có bàn nào thắng."} Bạn vẫn có thể chơi tiếp sau đó.</p> });
  };

  // One number away, nearest first. For the host only.
  const off = new Set(s.tables.filter((t) => !t.competing).map((t) => t.table_no)), quiet = new Set((s.unranked ?? []).map((t) => t.table_no));
  const near = useMemo(() => tickets.filter((t) => !off.has(t.table_no) && !quiet.has(t.table_no) && !winners.some((w) => w.table_no === t.table_no))
    .map((t) => ({ no: t.table_no, wants: [...new Set(t.rows.filter((_, i) => t.have[i] === 4).flat().filter((n) => !calls.includes(n)))] }))
    .filter((t) => t.wants.length > 0), [tickets, winners, calls, s.tables]);
  const joined = s.tables.filter((t) => t.competing && t.joined).length, playing = s.tables.filter((t) => t.competing).length;
  const key = (w: { table_no: number; row_no: number }) => `${l.run}-${w.table_no}-${w.row_no}`;
  const asking = phase === "playing" || phase === "won" ? (s.loto_private ?? []).filter((w) => !skipped.includes(key(w))) : [];
  const ticket = tickets.find((t) => t.table_no === open);

  return (
    <div className="console loto-host">
      <section className="control">
        <h1>Lô tô: {{ ready: "sẵn sàng", playing: "đang gọi số", won: "có bàn thắng!", closed: "đã kết thúc" }[phase]}</h1>
        {phase === "ready" && (
          <>
            <p className="big">{joined}/{playing} bàn đã đăng nhập.</p>
            {s.screen.phase === "waiting" && <p className="error">Chưa mở đăng nhập, nên các bàn chưa vào được. Chuyển về Ca sĩ mặt nạ, bấm “Mở đăng nhập”, rồi quay lại đây.</p>}
            <button className="next main" disabled={busy} onClick={() => void run(async () => { const bad = await loadTickets(s); return bad ? { ok: false, error: bad } : db.start(version); })}>Bắt đầu Lô tô</button>
          </>
        )}
        {(phase === "won" || phase === "closed") && winners.length > 0 && (
          <div className="loto-winner" role="alert">
            {(phase === "won" ? now : winners).map((w) => (
              <div key={w.table_no}><h2>{w.name}</h2><p className="num">Hàng {w.row_no}: {w.numbers.join(" · ")}</p><p>Đủ hàng ở số <b className="num">{calls[w.seq - 1]}</b> (số thứ {w.seq})</p></div>
            ))}
            {phase === "won" && now.length > 1 && <p><b>{now.length} bàn đồng giải.</b></p>}
          </div>
        )}
        {asking.map((w) => (
          <div key={w.table_no} className="loto-private" role="alert">
            <p><b>{w.name} đã đủ hàng {w.row_no}</b> ở số {calls[w.seq - 1]}: {w.numbers.join(" · ")}</p>
            <p>Bàn không nhận giải. Chỉ host thấy dòng này, màn hình lớn không hiện gì. Cứ nhập số tiếp nếu không cho thắng.</p>
            <div className="row"><button disabled={busy} onClick={() => setAsk({
              title: `Cho ${w.name} thắng?`, yes: "Cho thắng", run: () => run(() => db.allow(w.table_no, version)),
              body: <p>Màn hình lớn sẽ hiện KINH! và tên {w.name} ngay{phase === "won" ? ", cùng với bàn đang thắng" : ""}.</p> })}>Cho thắng</button>
              <button onClick={() => setSkipped([...skipped, key(w)])}>Bỏ qua</button></div>
          </div>
        ))}
        {phase === "won" && <button className="next main" disabled={busy} onClick={() => void run(() => db.next(version))}>Chơi tiếp</button>}
        {phase === "won" && <button className="next" disabled={busy} onClick={close}>Kết thúc Lô tô</button>}
        {phase === "closed" && <button disabled={busy} onClick={() => void run(() => db.next(version))}>Chơi tiếp ván này</button>}
        {phase === "playing" && (
          <form className="entry" onSubmit={submit}>
            <label>Số MC vừa gọi
              <input ref={box} className="num" value={typed} inputMode="numeric" autoComplete="off" maxLength={2} readOnly={busy} onChange={(e) => { setNote(""); setTyped(e.target.value.replace(/\D/g, "")); }} placeholder="Gõ số rồi Enter" />
            </label>
            <button className="main" disabled={busy || !typed}>Nhập</button>
          </form>
        )}
        {note && <p className="error" role="alert">{note}</p>}
        {calls.length > 0 && (
          <div className="typed">
            <p>Vừa nhập: <b className="num">{calls.at(-1)}</b></p>
            <p>5 số cuối, mới nhất trước: <b className="num">{calls.slice(-5).reverse().join(" · ")}</b></p>
            <button disabled={busy} onClick={undo}>Hoàn tác số vừa nhập</button>
          </div>
        )}
        <ol className="picks num" aria-label="Bảng số">
          {Array.from({ length: l.max }, (_, i) => i + 1).map((n) => <li key={n}><button className={calls.includes(n) ? (n === calls.at(-1) ? "in new" : "in") : ""} disabled={busy || phase !== "playing" || calls.includes(n)} onClick={() => call(n)}>{n}</button></li>)}
        </ol>
        {phase !== "ready" && <div className="menu">
          {phase === "playing" && <button disabled={busy} onClick={close}>Kết thúc Lô tô</button>}
          <button disabled={busy} onClick={() => setAsk(reset)}>Chơi lại từ đầu</button>
        </div>}
      </section>

      <section className="side">
        <div className="preview" aria-hidden="true"><Stage view={s.screen} now={live.now} fresh={fresh} online /></div>
        <CopyLink link={`${site()}screen.html#/${s.screen_key}`} />
        <p className="hint">Đã gọi {calls.length} số. {near.length} bàn chờ 1 số{near.length > 0 && `: ${near.slice(0, 14).map((t) => `bàn ${t.no} (${t.wants.join(", ")})`).join(", ")}${near.length > 14 ? "…" : ""}`}. Đừng đọc các bàn này lên.</p>
        {phase !== "ready" && winners.length > 0 && <p>Đã thắng: {winners.map((w) => w.name).join(", ")}</p>}
        <Tables s={s} onOpen={setOpen} />
        <p className="hint">Bấm vào một bàn để xem phiếu hoặc đổi máy.</p>
      </section>
      {ask && <Confirm ask={ask} onClose={() => setAsk(null)} />}
      {open !== null && (
        <TableDialog s={s} no={open} onClose={() => setOpen(null)} refresh={live.refresh}>
          {ticket && <div className="mini num" aria-label="Phiếu của bàn">{ticket.rows.map((row, r) => <div key={r} className={ticket.have[r] === 5 ? "full" : ""}>{grid(row, l.max).map((n, c) => <span key={c} className={n === null ? "none" : calls.includes(n) ? "in" : ""}>{n}</span>)}</div>)}</div>}
        </TableDialog>
      )}
    </div>
  );
}

