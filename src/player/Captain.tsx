import { useEffect, useRef, useState } from "react";
import { Live, guessClock, useLive, useServerNow } from "../lib/live";
import { clockText, points, seconds } from "../lib/format";
import type { CaptainState, Phase } from "../lib/types";
import type { Person } from "../lib/vnSearch";
import { client, getState, session } from "./api";
import { MyBoat, Notice, Shell } from "./look";
import { useDirectory, type Directory } from "./directory";
import { Search } from "./Search";
import { useSubmit } from "./submit";

const interval = (s: CaptainState | null, live: boolean) =>
  s?.phase === "finished" ? 60_000 : live ? 4000 : s?.phase === "guessing" ? 1000 : 5000;

export function Captain({ token, device, onLost }: { token: string; device: string; onLost: () => void }) {
  const [snap, live] = useLive(() => new Live<CaptainState>({
    fetch: (signal) => getState(token, device, signal),
    clock: (s) => s,
    interval,
    realtime: { client, lock: "yep-song-captain", channel: (s) => (s.phase === "finished" ? null : s.channel) },
  }));
  const s = snap.state;
  const { dir, reload } = useDirectory(token, device, s?.phase);
  const [picked, setPicked] = useState<Person | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const { pending, slow, send } = useSubmit({
    token, device, state: s, now: live.now,
    accepted: () => void live.refresh(),
    refused: (e) => {
      if (e === "NOT_CAPTAIN") { onLost(); return; }
      if (e === "UNKNOWN_EMPLOYEE") { reload(); setWarning("Danh sách vừa được cập nhật. Chọn lại tên nhé."); }
      void live.refresh();
    },
  });

  useEffect(() => { if (snap.error === "NOT_CAPTAIN") onLost(); }, [snap.error, onLost]);
  useEffect(() => { setPicked(null); setWarning(null); }, [s?.round_no, s?.phase, s?.starts_at]);
  useEffect(() => {
    if (s?.phase !== "finished") return;
    session.clear();
    history.replaceState(null, "", location.pathname);
  }, [s?.phase]);

  if (!s) return <Shell><Notice title={snap.online ? "Đang vào…" : "Mạng đang yếu"}>{!snap.online && <p>Trang sẽ tự thử lại. Bạn có thể đổi sang 4G/5G.</p>}</Notice></Shell>;

  const guessing = s.phase === "guessing" && !s.answer;
  return (
    <Shell table={s.table_name} busy={guessing}>
      {!snap.online && <p className="reconnect" role="status">Đang kết nối lại…</p>}
      <Body s={s} fresh={snap.fresh} online={snap.online} dir={dir} now={live.now}
        picked={picked} pick={(p) => { setWarning(null); setPicked(p); }}
        pending={pending?.employee ?? null} slow={slow} send={send} warning={warning} />
    </Shell>
  );
}

type BodyProps = {
  s: CaptainState; fresh: boolean; online: boolean; dir: Directory | null; now: () => number;
  picked: Person | null; pick: (p: Person | null) => void;
  pending: string | null; slow: boolean; send: (id: string) => void; warning: string | null;
};

function Body(p: BodyProps) {
  const { s, fresh, online, dir } = p;
  const showPoints = useAfter(s.phase, "revealed", 5000, fresh);
  const showRank = useAfter(s.phase, "leaderboard", 12000, fresh);

  switch (s.phase) {
    case "waiting":
    case "lobby":
      return (
        <Notice title="Điểm danh thành công!">
          <MyBoat no={s.table_no} />
          <p className="lead">Bạn là đại diện {s.table_name}. Đây là thuyền của bàn mình trên màn hình lớn.</p>
          <p className={online ? "light on" : "light"}><i aria-hidden="true" />{online ? "Đã kết nối" : "Đang kết nối lại…"}</p>
          <p className="weak">Giữ trang này mở và đừng tắt màn hình lúc đoán.</p>
        </Notice>
      );
    case "performing":
      return <Notice title="Lắng nghe và quan sát!" script><div className="ring" aria-hidden="true"><span className="ribbon-text">{s.round_no}</span></div><p className="mascot">{s.mascot_name}</p><p className="weak">Ô tìm tên sẽ mở sau tiết mục.</p></Notice>;
    case "guessing":
      return s.answer ? <Sent s={s} dir={dir} /> : <Guess {...p} />;
    case "locked":
      return s.answer ? <Sent s={s} dir={dir} /> : <Notice title="Hết giờ!"><p className="lead">Chờ vòng sau nhé.</p></Notice>;
    case "revealed":
      return showPoints ? <Result s={s} dir={dir} /> : <LookUp />;
    case "leaderboard":
      return showRank && s.standing ? <Rank s={s} /> : <LookUp />;
    case "finale":
      return <LookUp><p className="weak">Đã xoá danh sách tên khỏi máy này.</p></LookUp>;
    case "finished":
      return (
        <section className="notice" role="status">
          {s.standing ? <Rank s={s} /> : <h1>Cảm ơn cả bàn!</h1>}
          <p className="weak">Đã xoá danh sách tên khỏi máy này. Cảm ơn bạn đã chơi!</p>
        </section>
      );
  }
}

const LookUp = ({ children }: { children?: React.ReactNode }) => <Notice title="Nhìn lên màn hình!" script>{children}</Notice>;

/** True once `phase` has lasted `ms`, so the stage comes first. After a reload it is true at once. */
function useAfter(phase: Phase, wanted: Phase, ms: number, fresh: boolean) {
  const [ready, setReady] = useState(fresh);
  const first = useRef(fresh);
  useEffect(() => {
    if (phase !== wanted) { first.current = false; setReady(false); return; }
    if (first.current) { setReady(true); return; }
    const id = setTimeout(() => setReady(true), ms);
    return () => clearTimeout(id);
  }, [phase, wanted, ms]);
  return ready && phase === wanted;
}

function Guess({ s, dir, now, picked, pick, pending, slow, send, warning }: BodyProps) {
  const clock = guessClock(s, useServerNow(now));
  if (!s.competing) return <Notice title="Bàn này không tính điểm"><p>Mời bạn cùng xem trên màn hình lớn nhé.</p></Notice>;
  if (clock.stage === "countdown") return <Notice title="Chuẩn bị đoán!"><p className="count num ribbon-text" key={clock.countdown}>{clock.countdown}</p></Notice>;
  if (clock.stage === "over" && !pending) return <Notice title="Hết giờ!"><p className="lead">Chờ vòng sau nhé.</p></Notice>;

  const sending = pending ? dir?.byId.get(pending)?.name : null;
  return (
    <section className="guess">
      <div className="guess-head">
        <div className={clock.left <= 10_000 ? "timer urgent" : "timer"}>
          <span className="num" role="timer">{clockText(clock.left)}</span>
          <div className="bar" aria-hidden="true"><i style={{ transform: `scaleX(${clock.left / 90_000})` }} /></div>
        </div>
        {(s.hint1 || s.hint2) && (
          <ol className="hints" aria-label="Gợi ý" aria-live="polite">
            {[s.hint1, s.hint2].map((h, i) => h && <li key={i}><b>Gợi ý {i + 1}</b> {h}</li>)}
          </ol>
        )}
      </div>
      {pending ? (
        <div className="confirm" role="status">
          {sending && <p className="who">{sending}</p>}
          <p className="lead">{slow ? "Đang gửi lại…" : "Đang gửi…"}</p>
        </div>
      ) : picked ? (
        <div className="confirm">
          <p>Đáp án của bàn bạn:</p>
          <p className="who">{picked.name}</p>
          {picked.dept && <p className="dept">{picked.dept}</p>}
          <button className="primary" onClick={() => send(picked.id)}>Chốt đáp án</button>
          <button className="quiet" onClick={() => pick(null)}>Chọn lại</button>
          <p className="weak">Chốt rồi thì không đổi được.</p>
        </div>
      ) : (
        <>
          {warning && <p className="warning" role="alert">{warning}</p>}
          <Search dir={dir} past={s.past_singers} onPick={pick} />
        </>
      )}
    </section>
  );
}

const Sent = ({ s, dir }: { s: CaptainState; dir: Directory | null }) => (
  <Notice title="Đã chốt!" script>
    <p className="who">{(s.answer && dir?.byId.get(s.answer.employee_id)?.name) ?? ""}</p>
    <p className="lead">Trả lời sau <span className="num">{seconds(s.answer?.elapsed_ms ?? 0)}</span> giây</p>
  </Notice>
);

function Result({ s, dir }: { s: CaptainState; dir: Directory | null }) {
  const r = s.result;
  if (!r) return <LookUp />;
  if (!r.correct) return (
    <Notice title={s.answer ? "Chưa đúng rồi" : "Chưa có đáp án"}>
      <p className="score num">0 điểm</p>
      <p className="lead">{s.round_no < 5 ? "Vòng sau gỡ lại nhé!" : "Cảm ơn cả bàn đã chơi hết mình!"}</p>
    </Notice>
  );
  return (
    <Notice title="Chính xác!" script>
      <p className="who">{(s.answer && dir?.byId.get(s.answer.employee_id)?.name) ?? ""}</p>
      <p className="score num">+{points(r.points)}</p>
      <dl className="parts num">
        <div><dt>Trả lời đúng</dt><dd>{points(r.base)}</dd></div>
        <div><dt>Tốc độ</dt><dd>{points(r.speed)}</dd></div>
        {r.bonus > 0 && <div><dt>Chuỗi {r.streak} vòng đúng</dt><dd>{points(r.bonus)}</dd></div>}
      </dl>
    </Notice>
  );
}

const Rank = ({ s }: { s: CaptainState }) => (
  <section className="notice" role="status">
    <MyBoat no={s.table_no} />
    <h1 className="rank">Hạng <b className="ribbon-text num">{s.standing!.rank}</b></h1>
    <p className="lead"><b className="gold num">{points(s.standing!.total)}</b> {s.phase === "finished" ? "tổng điểm" : `điểm sau ${s.round_no} vòng`}</p>
  </section>
);
