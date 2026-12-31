import { useEffect, useState, type ReactNode } from "react";
import { guessClock, useServerNow, type Live } from "../lib/live";
import { clockText, points } from "../lib/format";
import type { HostState, HostTable, Phase } from "../lib/types";
import { Stage } from "../screen/Stage";
import { act, api, explain, type Action, type Employee } from "./api";
import { Confirm, Dialog, PersonPicker, site, type Ask } from "./ui";
import type { Demo } from "./demo";
import { clearResults, downloadResults, savedResults } from "./results";

const PHASE: Record<Phase, string> = {
  waiting: "Chưa mở đăng nhập", lobby: "Đang điểm danh", performing: "Đang biểu diễn", guessing: "Đang đoán", locked: "Đã khoá đáp án",
  revealed: "Đã công bố ca sĩ", leaderboard: "Bảng xếp hạng", finale: "Chung kết", finished: "Đã kết thúc",
};
const names = (t: HostTable[]) => t.map((x) => x.table_no).join(", ");

export function Console({ s, live, fresh, demo }: { s: HostState; live: Live<HostState>; fresh: boolean; demo: Demo }) {
  const v = s.screen;
  const now = useServerNow(live.now, 200);
  const clock = guessClock(v, now);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [ask, setAsk] = useState<Ask | null>(null);
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [screens, setScreens] = useState<number | null>(null);

  useEffect(() => setNote(""), [v.phase, v.round_no]);
  useEffect(() => {
    const check = () => api.screens().then(setScreens).catch(() => setScreens(null));
    void check();
    const id = setInterval(check, 5000);
    return () => clearInterval(id);
  }, []);

  const playing = s.tables.filter((t) => t.competing);
  const missing = playing.filter((t) => !t.joined), lost = playing.filter((t) => t.joined && !t.online);
  const waitingFor = playing.filter((t) => !t.answered);
  const round = s.rounds.find((r) => r.round_no === v.round_no);
  const upcoming = s.rounds.find((r) => r.round_no === v.round_no + 1);

  const go = async (a: Action) => {
    setBusy(true); setNote("");
    try {
      const r = await act(a, v.version);
      if (!r.ok) {
        if (r.error === "TABLES_MISSING") setNote(`Còn thiếu bàn ${r.missing?.join(", ")}.`);
        else if (r.error !== "STALE") setNote(explain(r.error));
      }
    } catch (e) { setNote(explain(e)); }
    await live.refresh();
    setBusy(false);
  };
  const run = async (f: () => Promise<unknown>) => {
    setNote("");
    try { await f(); } catch (e) { setNote(explain(e)); }
    await live.refresh();
  };

  const finish: Ask = {
    title: "Kết thúc và xoá danh sách nhân viên?", yes: "Kết thúc và xoá", danger: true, run: () => go("finish"),
    body: <><p>Toàn bộ tên nhân viên, ca sĩ và gợi ý sẽ bị xoá vĩnh viễn. Điểm của các bàn vẫn còn.</p><p>Nếu đây là buổi tổng duyệt, hãy quay lại và dùng “Làm lại từ đầu” trong Thao tác khác.</p></>,
  };
  const anyway: Ask = {
    title: `Vẫn bắt đầu khi thiếu ${missing.length} bàn?`, yes: "Vẫn bắt đầu", run: () => go("start_anyway"),
    body: <p>Chưa đăng nhập: bàn {names(missing)}. Các bàn này vẫn đăng nhập được sau.</p>,
  };

  // One large button for the next step
  const next: { label: string; run: () => void; off?: string } | null = (() => {
    switch (v.phase) {
      case "waiting": return { label: "Mở đăng nhập", run: () => void go("open_login"), off: s.tables.length === 0 ? "Chưa có bàn nào. Vào Chuẩn bị trước." : undefined };
      case "lobby": return { label: "Bắt đầu", run: () => void go("start_performance"), off: !upcoming ? "Chưa có thông tin vòng 1. Vào Chuẩn bị trước." : missing.length > 0 ? `Còn thiếu ${missing.length} bàn` : undefined };
      case "performing": return { label: "Mở đoán", run: () => void go("open_guessing") };
      case "guessing": return { label: "Khoá đáp án", run: () => void go("lock"), off: clock.stage !== "over" && waitingFor.length > 0 ? "Tự khoá khi hết giờ hoặc khi đủ đáp án" : undefined };
      case "locked": return { label: "Công bố ca sĩ", run: () => void go("reveal") };
      case "revealed": return v.round_no < 5 ? { label: "Bảng xếp hạng", run: () => void go("leaderboard") } : { label: "Chung kết", run: () => void go("finale") };
      case "leaderboard": return { label: `Bắt đầu vòng ${v.round_no + 1}`, run: () => void go("start_performance"), off: upcoming ? undefined : `Chưa có thông tin vòng ${v.round_no + 1}. Vào Chuẩn bị trước.` };
      case "finale": return { label: "Kết thúc và xoá danh sách nhân viên", run: () => setAsk(finish) };
      default: return null;
    }
  })();

  const shown = v.hint2 ? 2 : v.hint1 ? 1 : 0;
  const elapsed = 90_000 - clock.left;
  const hintDue = clock.stage === "open" && ((shown === 0 && elapsed >= 30_000) || (shown === 1 && elapsed >= 60_000));
  const top = v.standings ?? [];
  const tie = (v.phase === "finale" || v.phase === "finished") && top.length > 1 && top[0].total > 0 && top[0].total === top[1].total;
  const results = (v.phase === "finished" || v.phase === "leaderboard") && Object.keys(savedResults()).length > 0;
  const link = `${site()}screen.html#/${s.screen_key}`;

  return (
    <div className="console">
      <section className="control">
        <h1>{v.round_no > 0 && `Vòng ${v.round_no}: `}{PHASE[v.phase]}</h1>
        {v.phase === "guessing" && (
          <div className="facts">
            <p className={clock.left <= 10_000 ? "clock num urgent" : "clock num"}>{clock.stage === "countdown" ? `Mở sau ${clock.countdown}` : clockText(clock.left)}</p>
            <p><b className="num">{playing.length - waitingFor.length}/{playing.length}</b> đã chốt</p>
            <p><b className="num">{s.correct_so_far}</b> đúng</p>
          </div>
        )}
        {v.phase === "locked" && <p className="big">{v.submitted.length}/{playing.length} bàn đã chốt, {s.correct_so_far} bàn đúng.</p>}
        {v.phase === "revealed" && <p className="big">Ca sĩ: {v.singer?.name}. {v.correct_tables?.length ?? 0} bàn đúng.</p>}
        {(v.phase === "waiting" || v.phase === "lobby") && <p className="big">{v.joined_count}/{playing.length} bàn đã điểm danh{lost.length > 0 && `, ${lost.length} bàn mất kết nối`}.</p>}
        {v.phase === "finished" && <div className="done"><p className="big">Đã xoá danh sách nhân viên.</p><p>Giờ hãy tải kết quả, rồi tự xoá file CSV nhân viên và ảnh ca sĩ.</p></div>}

        {next && <button className="next main" disabled={busy || Boolean(next.off)} onClick={next.run}>{next.label}</button>}
        {next?.off && <p className="hint">{next.off}</p>}
        {v.phase === "lobby" && missing.length > 0 && upcoming && <button disabled={busy} onClick={() => setAsk(anyway)}>Vẫn bắt đầu</button>}
        {v.phase === "guessing" && (
          <button className={hintDue ? "hint-button due" : "hint-button"} disabled={busy || shown === 2 || clock.stage !== "open"} onClick={() => void go("show_hint")}>
            {shown === 2 ? "Đã mở cả 2 gợi ý" : `Mở gợi ý ${shown + 1}: ${shown === 0 ? round?.hint1 : round?.hint2}`}
          </button>
        )}
        {shown > 0 && v.phase === "guessing" && <p className="hint">Đang hiện: {[v.hint1, v.hint2].filter(Boolean).join(" / ")}</p>}
        {note && <p className="error" role="alert">{note}</p>}
        {tie && <p className="error" role="alert">{top[0].name} và {top[1].name} bằng điểm. Hệ thống đã xét số câu đúng rồi tổng thời gian. Nếu vẫn bằng nhau, hãy phân định trên sân khấu.</p>}

        {demo.on && (
          <div className="demo">
            <p><b>Bản demo, tên người là giả.</b>{round && v.phase !== "finished" && <> Đáp án vòng này: <b>{round.singer_name}</b>.</>}</p>
            <label><input type="checkbox" checked={demo.bots} onChange={(e) => demo.setBots(e.target.checked)} />Máy trả lời thay các bàn chưa đăng nhập</label>
          </div>
        )}
        <div className="more">
          <button aria-expanded={menu} onClick={() => setMenu(!menu)}>Thao tác khác</button>
          {menu && (
            <div className="menu">
              {v.phase === "lobby" && <button disabled={busy} onClick={() => void go("close_login")}>Đóng đăng nhập</button>}
              {["revealed", "leaderboard", "finale"].includes(v.phase) && <button disabled={busy} onClick={() => setAsk({
                title: "Hoàn tác công bố?", yes: "Hoàn tác", run: () => go("undo_reveal"),
                body: <p>Màn hình quay lại lúc đã khoá đáp án và điểm vòng {v.round_no} được tính lại khi công bố lần nữa. Dùng khi chọn nhầm ca sĩ.</p> })}>Hoàn tác công bố</button>}
              {["guessing", "locked"].includes(v.phase) && <button disabled={busy} onClick={() => setAsk({
                title: `Đoán lại vòng ${v.round_no}?`, yes: "Đoán lại", danger: true, run: () => go("restart_round"),
                body: <p>Xoá {v.submitted.length} đáp án của vòng này và quay lại lúc biểu diễn. Chỉ dùng khi có sự cố kỹ thuật.</p> })}>Đoán lại vòng này</button>}
              {!results && <button onClick={() => { if (!downloadResults()) setNote("Chưa có kết quả để tải."); }}>Tải kết quả (CSV)</button>}
              <button onClick={() => setAsk({
                title: "Làm lại từ đầu?", yes: "Xoá điểm và làm lại", danger: true, run: () => run(async () => { await api.reset(); clearResults(); }),
                body: <p>Xoá toàn bộ đáp án và điểm, và đăng xuất các bàn. Danh sách nhân viên, các vòng và thẻ QR được giữ lại{v.phase === "finished" && ", trừ những gì đã xoá khi kết thúc"}.</p> })}>Làm lại từ đầu</button>
            </div>
          )}
        </div>
        {results && <button onClick={downloadResults}>Tải kết quả (CSV)</button>}
        {top.length > 0 && <ol className="standings num">{top.slice(0, 8).map((t) => <li key={t.table_no}><span>{t.rank}. {t.name}</span><b>{points(t.total)}</b></li>)}</ol>}
        {top.length > 0 && s.unranked && s.unranked.length > 0 && <p className="hint">Không xếp hạng (chỉ host thấy): {s.unranked.map((t) => `${t.name} ${points(t.total)}`).join(", ")}</p>}
      </section>

      <section className="side">
        <div className="preview" aria-hidden="true"><Stage view={v} now={live.now} fresh={fresh} online /></div>
        <p className={screens === 0 ? "error" : "hint"} role="status">{screens === null ? "Khán giả đang thấy" : screens === 0 ? "Chưa có màn hình lớn nào kết nối" : `${screens} màn hình lớn đang kết nối`}</p>
        <CopyLink link={link} />
        <Tables s={s} onOpen={setOpen} />
      </section>
      {ask && <Confirm ask={ask} onClose={() => setAsk(null)} />}
      {open !== null && <TableDialog s={s} no={open} onClose={() => setOpen(null)} refresh={live.refresh} />}
    </div>
  );
}

export function CopyLink({ link }: { link: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(link); setDone(true); setTimeout(() => setDone(false), 2000); } catch { /* the field can still be copied by hand */ } };
  return (
    <div className="copy">
      <label>Link màn hình lớn (đừng gửi vào nhóm chat)<input readOnly value={link} onFocus={(e) => e.target.select()} /></label>
      <button onClick={copy}>{done ? "Đã chép" : "Chép link"}</button>
    </div>
  );
}

export function Tables({ s, onOpen }: { s: HostState; onOpen: (n: number) => void }) {
  const guessing = s.screen.active_game !== "loto" && (s.screen.phase === "guessing" || s.screen.phase === "locked");
  const weight = (t: HostTable) => (!t.competing ? 3 : !t.joined ? 0 : !t.online ? 1 : 2);
  const before = s.screen.phase === "waiting" || s.screen.phase === "lobby";
  const list = before ? [...s.tables].sort((a, b) => weight(a) - weight(b) || a.table_no - b.table_no) : s.tables;
  const state = (t: HostTable) => !t.competing ? "không tính điểm" : guessing && t.answered ? "đã chốt" : !t.joined ? "chưa đăng nhập" : !t.online ? "mất kết nối" : guessing ? "chưa chốt" : "sẵn sàng";
  return (
    <>
      <div className="legend"><h2>Các bàn</h2>
        <span className="out">Chưa đăng nhập</span><span className="lost">Mất kết nối</span><span className="in">{guessing ? "Chưa chốt" : "Sẵn sàng"}</span>{guessing && <span className="answered">Đã chốt</span>}</div>
      <ul className="tables">
        {list.map((t) => (
          <li key={t.table_no}><button className={`num ${guessing && t.answered ? "answered" : !t.joined ? "out" : !t.online ? "lost" : "in"}${t.competing ? "" : " off"}`}
            title={`${t.name}: ${state(t)}`} aria-label={`${t.name}: ${state(t)}`} onClick={() => onOpen(t.table_no)}>{t.table_no}</button></li>
        ))}
      </ul>
    </>
  );
}

export function TableDialog({ s, no, onClose, refresh, children }: { s: HostState; no: number; onClose: () => void; refresh: () => Promise<void>; children?: ReactNode }) {
  const t = s.tables.find((x) => x.table_no === no);
  const [people, setPeople] = useState<Employee[]>([]);
  const [who, setWho] = useState(""), [note, setNote] = useState(""), [sure, setSure] = useState(false);
  const paper = s.screen.active_game !== "loto" && s.screen.phase === "guessing" && Boolean(t?.competing) && !t?.answered;
  useEffect(() => { if (paper) api.employees().then(setPeople).catch((e) => setNote(explain(e))); }, [paper]);
  if (!t) return null;
  const release = async () => { try { await api.release(no); await refresh(); onClose(); } catch (e) { setNote(explain(e)); } };
  const send = async () => {
    try {
      const r = await api.submitFor(no, who);
      if (!r.ok) { setNote(explain(r.error)); return; }
      await refresh();
      if (r.repeat) setNote("Bàn này đã chốt trước đó, nên giữ đáp án cũ."); else onClose();
    } catch (e) { setNote(explain(e)); }
  };
  const turn = async () => { try { await api.setTableOn(no, !t.competing); await refresh(); } catch (e) { setNote(explain(e)); } };
  const chosen = people.find((p) => p.id === who);
  return (
    <Dialog title={t.name} onClose={onClose}>
      <div className="body">
        <p>{t.joined ? (t.online ? "Máy đại diện đang kết nối." : "Máy đại diện mất kết nối.") : "Chưa có máy nào đăng nhập."}{t.answered && " Đã chốt đáp án vòng này."}</p>
        {paper && (
          <div className="paper">
            <PersonPicker people={people} value={who} onPick={setWho} label="Nhập đáp án giấy" />
            {chosen && <button className="main" onClick={() => void send()}>Chốt {chosen.name} ({chosen.dept})</button>}
          </div>
        )}
        {children}
        {t.joined && (sure
          ? <div className="row"><span>Máy hiện tại sẽ bị đăng xuất.</span><button className="danger" onClick={() => void release()}>Cho đổi máy</button></div>
          : <button onClick={() => setSure(true)}>Đổi máy đại diện</button>)}
        {s.unranked && <div className="row"><span>{t.competing ? "Bàn đang chơi." : "Bàn đang tắt: không cần đăng nhập, không trả lời và không thắng được."}</span><button onClick={() => void turn()}>{t.competing ? "Tắt bàn này" : "Bật bàn này"}</button></div>}
        {note && <p className="error" role="alert">{note}</p>}
      </div>
      <div className="row end"><button onClick={onClose}>Đóng</button></div>
    </Dialog>
  );
}
