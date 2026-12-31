import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { HostRound, HostState } from "../lib/types";
import { api, explain, type Employee } from "./api";
import { readPeople } from "./csv";
import { clearDemo, loadDemo } from "./demo";
import { Confirm, PersonPicker, type Ask } from "./ui";

export function Setup({ s, demo, refresh }: { s: HostState; demo: boolean; refresh: () => Promise<void> }) {
  const [people, setPeople] = useState<Employee[]>([]);
  const load = useCallback(() => api.employees().then(setPeople).catch(() => {}), []);
  useEffect(() => { void load(); }, [load, s.employees]);
  const editable = s.screen.phase === "waiting" || s.screen.phase === "lobby";
  const checks: [string, boolean][] = [
    [`Danh sách nhân viên (${s.employees} người)`, s.employees > 0],
    [`${s.tables.length} bàn`, s.tables.length > 0],
    [`${s.rounds.length}/5 vòng`, s.rounds.length === 5],
  ];
  return (
    <div className="setup">
      <ul className="checks">{checks.map(([t, ok]) => <li key={t} className={ok ? "ok" : ""}><i aria-hidden="true" />{t}<span className="sr">{ok ? ": xong" : ": chưa xong"}</span></li>)}</ul>
      {!editable && <p className="error">Trò chơi đang chạy: chỉ sửa được các vòng chưa có điểm.</p>}
      {(demo || s.employees === 0) && <DemoData s={s} on={demo && s.rounds.length === 5} refresh={refresh} />}
      <Employees count={s.employees} editable={editable} refresh={refresh} />
      <TablesForm key={String(demo)} s={s} editable={editable} refresh={refresh} />
      <section>
        <h2>5 vòng</h2>
        <p className="hint">Chỉ host và nhóm chuẩn bị được biết trang này. Ảnh: tải lên Supabase Storage rồi dán link. Ảnh mascot nền trong suốt sẽ thành bóng dưới nước.</p>
        {[1, 2, 3, 4, 5].map((n) => <RoundForm key={`${n} ${demo}`} n={n} saved={s.rounds.find((r) => r.round_no === n)} people={people} refresh={refresh} />)}
      </section>
    </div>
  );
}

/** Offered only while there is no real employee list, so it can never replace one. */
function DemoData({ s, on, refresh }: { s: HostState; on: boolean; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [ask, setAsk] = useState<Ask | null>(null);
  const run = async (f: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await f(); } catch (e) { setError(explain(e)); }
    await refresh();
    setBusy(false);
  };
  const ready = s.screen.phase === "waiting" || s.screen.phase === "lobby";
  return (
    <section>
      <h2>Chơi thử với dữ liệu demo</h2>
      {on ? <p className="hint">Đang dùng 300 tên giả và 5 vòng mẫu. Xoá dữ liệu demo trước khi nhập danh sách thật. Các bàn và thẻ QR được giữ lại.</p>
        : <p className="hint">Nạp 300 tên giả, 5 vòng mẫu, và 54 bàn nếu chưa có bàn nào. Không cần đủ người: máy sẽ trả lời thay các bàn trống.</p>}
      <div className="row">
        {on ? <button className="danger" disabled={busy} onClick={() => setAsk({ title: "Xoá dữ liệu demo?", yes: "Xoá demo", danger: true, run: () => run(clearDemo),
              body: <p>Xoá tên giả, 5 vòng mẫu và mọi điểm chơi thử, rồi đăng xuất các bàn. Các bàn và thẻ QR được giữ lại.</p> })}>Xoá dữ liệu demo</button>
          : <button className="main" disabled={busy || !ready} onClick={() => void run(() => loadDemo(s))}>{busy ? "Đang nạp…" : "Nạp dữ liệu demo"}</button>}
      </div>
      {!on && !ready && <p className="hint">Trò chơi vừa rồi chưa được đặt lại. Vào Điều khiển, Thao tác khác, Làm lại từ đầu.</p>}
      {error && <p className="error" role="status">{error}</p>}
      {ask && <Confirm ask={ask} onClose={() => setAsk(null)} />}
    </section>
  );
}

function Employees({ count, editable, refresh }: { count: number; editable: boolean; refresh: () => Promise<void> }) {
  const [rows, setRows] = useState<{ name: string; dept: string }[]>([]);
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null), [busy, setBusy] = useState(false), [ask, setAsk] = useState<Ask | null>(null);
  const read = async (f: File | undefined) => {
    setNote(null); setRows([]);
    if (!f) return;
    const r = readPeople(await f.arrayBuffer());
    if (r.error) setNote({ bad: true, text: r.error }); else setRows(r.rows);
  };
  const save = async () => {
    setBusy(true);
    try { const n = await api.importEmployees(rows); setNote({ bad: false, text: `Đã nhập ${n} người.` }); setRows([]); await refresh(); } catch (e) { setNote({ bad: true, text: explain(e) }); }
    setBusy(false);
  };
  return (
    <section>
      <h2>Danh sách nhân viên</h2>
      <p className="hint">File CSV UTF-8 với hai cột name,dept. Nhập lại sẽ thay toàn bộ danh sách cũ. Đừng nhập dữ liệu cá nhân nào khác.</p>
      <div className="row"><input type="file" accept=".csv,text/csv" disabled={!editable} aria-label="Chọn file CSV" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
        {count > 0 && <button className="danger" onClick={() => setAsk({ title: `Xoá ${count} tên ngay?`, yes: "Xoá hết tên", danger: true,
          body: <p>Xoá nhân viên, ca sĩ và gợi ý khỏi máy chủ. Dùng khi huỷ sự kiện hoặc sau tổng duyệt.</p>,
          run: async () => { try { await api.purge(); setNote({ bad: false, text: "Đã xoá." }); await refresh(); } catch (e) { setNote({ bad: true, text: explain(e) }); } } })}>Xoá hết tên</button>}</div>
      {rows.length > 0 && (
        <div className="csv">
          <p><b>{rows.length} người</b> trong file. Kiểm tra dấu tiếng Việt:</p>
          <table><thead><tr><th>Tên</th><th>Phòng ban</th></tr></thead><tbody>{rows.slice(0, 8).map((r, i) => <tr key={i}><td>{r.name}</td><td>{r.dept}</td></tr>)}</tbody></table>
          <button className="main" disabled={busy} onClick={() => void save()}>{busy ? "Đang nhập…" : `Nhập ${rows.length} người`}</button>
        </div>
      )}
      {note && <p className={note.bad ? "error" : "good"} role="status">{note.text}</p>}
      {ask && <Confirm ask={ask} onClose={() => setAsk(null)} />}
    </section>
  );
}

type Row = { table_no: number; name: string; competing: boolean };
function TablesForm({ s, editable, refresh }: { s: HostState; editable: boolean; refresh: () => Promise<void> }) {
  const saved = (): Row[] => s.tables.map(({ table_no, name, competing }) => ({ table_no, name, competing }));
  const [rows, setRows] = useState<Row[]>(() => (s.tables.length ? saved() : make(54, [])));
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null), [ask, setAsk] = useState<Ask | null>(null);
  const save = async () => {
    try { const n = await api.saveTables(rows); setNote({ bad: false, text: `Đã lưu ${n} bàn.` }); await refresh(); } catch (e) { setNote({ bad: true, text: explain(e) }); }
  };
  const removed = s.tables.length - rows.length;
  const edit = (i: number, p: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <section>
      <h2>Các bàn</h2>
      <div className="row"><label>Số bàn<input type="number" min={1} max={99} value={rows.length} disabled={!editable} onChange={(e) => { const n = Math.floor(e.target.valueAsNumber); if (n >= 1 && n <= 99) setRows(make(n, rows)); }} /></label>
        <button className="main" disabled={!editable || rows.some((r) => !r.name.trim())} onClick={() => (removed > 0
          ? setAsk({ title: `Bỏ ${removed} bàn?`, yes: "Bỏ và lưu", danger: true, body: <p>Thẻ QR đã in của các bàn bị bỏ sẽ không dùng được nữa.</p>, run: save }) : void save())}>Lưu các bàn</button></div>
      <details><summary>Đổi tên bàn, chọn bàn không tính điểm</summary>
        <ul className="names">{rows.map((r, i) => <li key={r.table_no}><span className="num">{r.table_no}</span>
          <input aria-label={`Tên bàn ${r.table_no}`} value={r.name} maxLength={24} disabled={!editable} onChange={(e) => edit(i, { name: e.target.value })} />
          <label><input type="checkbox" checked={r.competing} disabled={!editable} onChange={(e) => edit(i, { competing: e.target.checked })} />tính điểm</label></li>)}</ul>
      </details>
      {note && <p className={note.bad ? "error" : "good"} role="status">{note.text}</p>}
      {ask && <Confirm ask={ask} onClose={() => setAsk(null)} />}
    </section>
  );
}
const make = (n: number, old: Row[]): Row[] => Array.from({ length: n }, (_, i) => old[i] ?? { table_no: i + 1, name: `Bàn ${i + 1}`, competing: true });

function RoundForm({ n, saved, people, refresh }: { n: number; saved?: HostRound; people: Employee[]; refresh: () => Promise<void> }) {
  const [singer, setSinger] = useState(saved?.singer_id ?? "");
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!singer) { setNote({ bad: true, text: "Chọn ca sĩ trước." }); return; }
    const f = new FormData(e.currentTarget), get = (k: string) => String(f.get(k) ?? "").trim();
    try {
      await api.saveRound({ round: n, mascot: get("mascot"), mascotUrl: get("mascotUrl"), singer, photoUrl: get("photoUrl"), hint1: get("hint1"), hint2: get("hint2") });
      setNote({ bad: false, text: `Đã lưu vòng ${n}.` });
      await refresh();
    } catch (x) { setNote({ bad: true, text: explain(x) }); }
  };
  return (
    <details className="round" open={!saved}>
      <summary>Vòng {n}{saved ? `: ${saved.mascot_name}, đã lưu` : ": chưa có"}</summary>
      <form onSubmit={save}>
        <label>Tên mascot<input name="mascot" required maxLength={40} defaultValue={saved?.mascot_name} /></label>
        <PersonPicker people={people} value={singer} onPick={setSinger} label="Ca sĩ (bí mật)" />
        <label>Gợi ý 1<input name="hint1" required maxLength={90} defaultValue={saved?.hint1} /></label>
        <label>Gợi ý 2<input name="hint2" required maxLength={90} defaultValue={saved?.hint2} /></label>
        <label>Link ảnh mascot (không bắt buộc)<input name="mascotUrl" type="url" pattern="https://.*" defaultValue={saved?.mascot_image_url ?? ""} /></label>
        <label>Link ảnh ca sĩ (không bắt buộc)<input name="photoUrl" type="url" pattern="https://.*" defaultValue={saved?.singer_photo_url ?? ""} /></label>
        <div className="row"><button className="main">Lưu vòng {n}</button>{note && <p className={note.bad ? "error" : "good"} role="status">{note.text}</p>}</div>
      </form>
    </details>
  );
}
