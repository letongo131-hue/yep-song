import { useEffect, useState, type FormEvent } from "react";
import { configured } from "../lib/supabase";
import { Live, useLive } from "../lib/live";
import type { HostState } from "../lib/types";
import { api, client } from "./api";
import { rehearsal, useHash } from "./ui";
import { useAutoLock } from "./autolock";
import { useDemo } from "./demo";
import { saveResults } from "./results";
import { Console } from "./Console";
import { Setup } from "./Setup";
import { GameSwitch, LotoConsole } from "../loto/Host";
import { QrCards } from "./QrCards";

export function App() {
  const [user, setUser] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!configured) return;
    void client.auth.getSession().then(({ data }) => setUser(data.session?.user.id ?? null));
    const { data } = client.auth.onAuthStateChange((_, s) => setUser(s?.user.id ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  if (!configured) return <p className="plain">Thiếu VITE_SUPABASE_URL hoặc VITE_SUPABASE_PUBLISHABLE_KEY khi build trang.</p>;
  if (user === undefined) return <p className="plain">Đang mở…</p>;
  return user ? <Host key={user} /> : <SignIn />;
}

function SignIn() {
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError("");
    const { error: bad } = await client.auth.signInWithPassword({ email: String(f.get("email")), password: String(f.get("password")) }).catch((x: Error) => ({ error: x }));
    setBusy(false);
    if (bad) setError(/credentials/i.test(bad.message) ? "Email hoặc mật khẩu chưa đúng." : "Chưa đăng nhập được. Kiểm tra mạng rồi thử lại.");
  };
  return (
    <form className="signin" onSubmit={submit}>
      <h1>Bàn điều khiển Sóng</h1>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      <label>Mật khẩu<input name="password" type="password" autoComplete="current-password" required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="main" disabled={busy}>{busy ? "Đang đăng nhập…" : "Đăng nhập"}</button>
    </form>
  );
}

function Host() {
  const [snap, live] = useLive(() => new Live<HostState>({ fetch: api.state, clock: (s) => s.screen, interval: () => 1000 }));
  const hash = useHash();
  const s = snap.state;
  useAutoLock(s, live);
  const demo = useDemo(s);
  useEffect(() => { if (s) saveResults(s.screen); }, [s?.screen.version, s?.screen.phase]);
  const out = () => void client.auth.signOut({ scope: "local" });
  if (snap.error === "NOT_HOST") return <div className="signin"><h1>Chưa có quyền</h1><p>Tài khoản này chưa có trong danh sách host. Thêm nó theo bước 1.4 trong README, rồi tải lại trang.</p><button onClick={out}>Đăng xuất</button></div>;
  if (!s) return <p className="plain">{snap.online ? "Đang tải…" : "Mất mạng, đang thử lại…"}</p>;
  if (hash === "#/qr") return <QrCards tables={s.tables} />;
  return (
    <div className="host">
      <nav>
        <strong>Sóng{demo.on && " (demo)"}{rehearsal() && " · BẢN THỬ"}</strong>
        <a href="#/" aria-current={hash !== "#/setup" ? "page" : undefined}>Điều khiển</a>
        <a href="#/setup" aria-current={hash === "#/setup" ? "page" : undefined}>Chuẩn bị</a>
        <a href="#/qr">Thẻ QR</a>
        <span className="gap" />
        <span className={snap.online ? "net" : "net bad"} role="status">{snap.online ? "Đã kết nối" : "Mất mạng, đang thử lại…"}</span>
        <button onClick={out}>Đăng xuất</button>
      </nav>
      {hash === "#/setup" ? <Setup s={s} demo={demo.on} refresh={live.refresh} /> : <><GameSwitch s={s} refresh={live.refresh} />{s.screen.active_game === "loto" && s.screen.loto ? <LotoConsole s={s} live={live} fresh={snap.fresh} /> : <Console s={s} live={live} fresh={snap.fresh} demo={demo} />}</>}
    </div>
  );
}
