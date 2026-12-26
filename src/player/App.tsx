import { useCallback, useEffect, useState, type ReactNode } from "react";
import { configured } from "../lib/supabase";
import { isUuid } from "../lib/format";
import type { LoginStatus } from "../lib/types";
import { getLoginStatus, joinTable, session } from "./api";
import { Captain } from "./Captain";

const fromHash = () => /^#\/join\/([^/?#]+)/.exec(location.hash)?.[1] ?? null;

export function Shell({ table, calm = true, children }: { table?: string; calm?: boolean; children: ReactNode }) {
  return (
    <div className="app">
      <div className={calm ? "sea" : "sea sea-low"} aria-hidden="true"><i /><i /><i /></div>
      {table && <header className="top"><span className="table-name">{table}</span></header>}
      <main>{children}</main>
    </div>
  );
}

export const Notice = ({ title, children }: { title: string; children?: ReactNode }) => (
  <section className="notice" role="status"><h1>{title}</h1>{children}</section>
);

export function App() {
  const [token, setToken] = useState(() => fromHash() ?? session.token());
  const [captain, setCaptain] = useState(() => token !== null && token === session.token());

  useEffect(() => {
    const change = () => {
      const t = fromHash();
      if (!t || t === token) return;
      setToken(t);
      setCaptain(t === session.token());
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, [token]);

  const lost = useCallback(() => { session.forgetToken(); setCaptain(false); }, []);

  if (!configured) return <Shell><Notice title="Trang chưa sẵn sàng"><p>Báo ban tổ chức giúp nhé.</p></Notice></Shell>;
  if (!token) return <Shell><Notice title="Quét mã QR trên bàn"><p>Mỗi bàn có một mã riêng để vào trò chơi.</p></Notice></Shell>;
  if (!isUuid(token)) return <BadCode />;
  if (captain) return <Captain key={token} token={token} device={session.device()} onLost={lost} />;
  return <Gate key={token} token={token} onJoined={() => { session.remember(token); setCaptain(true); }} />;
}

const BadCode = () => <Shell><Notice title="Mã QR không đúng"><p>Quét lại thẻ QR trên bàn, hoặc báo ban tổ chức.</p></Notice></Shell>;
const Again = () => <button className="quiet" onClick={() => location.reload()}>Thử lại</button>;

/** Before login: polls gently while visible, never opens a socket, never logs in by itself. */
function Gate({ token, onJoined }: { token: string; onJoined: () => void }) {
  const [status, setStatus] = useState<LoginStatus | null>(null);
  const [stop, setStop] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (stop) return;
    let alive = true, asking = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      clearTimeout(timer);
      if (document.visibilityState !== "visible" || asking) return; // visibilitychange asks again
      asking = true;
      try {
        const r = await getLoginStatus(token);
        if (!alive) return;
        setOffline(false);
        if (!r.ok) { setStop(r.error); return; }
        setStatus(r);
        if (r.taken) { setStop("TAKEN"); return; }
      } catch { if (alive) setOffline(true); } finally { asking = false; }
      if (alive) timer = setTimeout(ask, 7000 + Math.random() * 6000);
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    window.addEventListener("online", ask);
    return () => { alive = false; clearTimeout(timer); document.removeEventListener("visibilitychange", ask); window.removeEventListener("online", ask); };
  }, [token, stop]);

  const join = async () => {
    setBusy(true);
    try {
      const r = await joinTable(token, session.device());
      if (r.ok) { onJoined(); return; }
      if (r.error === "LOGIN_CLOSED") setStatus((s) => s && { ...s, open: false });
      else setStop(r.error);
    } catch { setOffline(true); }
    setBusy(false);
  };

  const name = status?.name;
  if (stop === "BAD_QR") return <BadCode />;
  if (stop === "OTHER_TABLE") return <Shell table={name}><Notice title="Máy này đã đăng nhập cho bàn khác."><p>Mỗi máy chỉ đại diện cho một bàn. Nhờ một người khác trong bàn quét mã nhé.</p><Again /></Notice></Shell>;
  if (stop) return <Shell table={name}><Notice title="Bàn này đã có đại diện."><p>Cần đổi máy? Báo ban tổ chức.</p><Again /></Notice></Shell>;
  if (!status) return <Shell><Notice title={offline ? "Mạng đang yếu" : "Đang mở…"}>{offline && <p>Trang sẽ tự thử lại. Bạn có thể đổi sang 4G/5G.</p>}</Notice></Shell>;
  return (
    <Shell>
      <section className="gate">
        <h1 className="big-table">{status.name}</h1>
        {status.open ? (
          <>
            <p>Kiểm tra đúng số bàn của bạn. Mỗi bàn chỉ một máy đăng nhập.</p>
            <button className="primary" onClick={join} disabled={busy}>{busy ? "Đang đăng nhập…" : "Tôi là đại diện bàn, đăng nhập"}</button>
          </>
        ) : <p className="lead" role="status">Chưa mở đăng nhập. Chờ hiệu lệnh từ MC nhé!</p>}
        {offline && <p className="weak" role="status">Mạng đang yếu, trang sẽ tự thử lại.</p>}
      </section>
    </Shell>
  );
}
