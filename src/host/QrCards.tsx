import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { HostTable } from "../lib/types";
import { downloadPdf, downloadZip } from "./qr-files";
import { rehearsal, site } from "./ui";
import { TICKETS_NEEDED } from "../loto/tickets";
import { downloadTicketPdf, downloadTicketZip } from "../loto/print";

/** The QR codes to print: 4 x 4 cm files, or A6 cards with four on each A4 sheet. */
export function QrCards({ tables }: { tables: HostTable[] }) {
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const make = async (f: () => Promise<void>) => { setBusy(true); setError(""); try { await f(); } catch { setError("Chưa tạo được file. Tải lại trang rồi thử lại."); } setBusy(false); };
  const key = tables.map((t) => t.token).join();
  useEffect(() => {
    let alive = true;
    void Promise.all(tables.map(async (t) => [t.token, await QRCode.toString(`${site()}#/join/${t.token}`, { type: "svg", errorCorrectionLevel: "M", margin: 0 })] as const))
      .then((all) => { if (alive) setCodes(Object.fromEntries(all)); });
    return () => { alive = false; };
  }, [key]);
  const temporary = rehearsal() || !location.protocol.startsWith("https") || /^(localhost|127\.|10\.|192\.168\.)/.test(location.hostname);
  const playing = tables.filter((t) => t.competing).length;
  const sheets = Array.from({ length: Math.ceil(tables.length / 4) }, (_, i) => tables.slice(i * 4, i * 4 + 4));
  return (
    <div className="qr">
      <div className="bar">
        <a href="#/">Quay lại</a>
        <button className="main" disabled={busy || tables.length === 0} onClick={() => void make(() => downloadPdf(tables))}>{busy ? "Đang tạo…" : "Tải PDF mã 4 × 4 cm"}</button>
        <button disabled={tables.length === 0} onClick={() => downloadZip(tables)}>Tải từng mã (SVG)</button>
        <button disabled={tables.length === 0} onClick={() => window.print()}>In thẻ A6</button>
        {temporary ? <p className="error">Đây là địa chỉ thử ({site()}). Chỉ in thẻ từ địa chỉ web chính thức, vì địa chỉ nằm trong mã.</p>
          : <p>Mã sẽ mở {site()}. In khổ A4, tỉ lệ 100%. Chừa viền trắng ít nhất 4 mm quanh mỗi mã.</p>}
        <h2>Phiếu Lô tô (A5)</h2>
        <button className="main" disabled={busy || playing !== TICKETS_NEEDED} onClick={() => void make(() => downloadTicketPdf(tables))}>{busy ? "Đang tạo…" : "Tải tất cả phiếu (PDF)"}</button>
        <button disabled={busy || playing !== TICKETS_NEEDED} onClick={() => void make(() => downloadTicketZip(tables))}>Tải từng bàn (ZIP)</button>
        {playing !== TICKETS_NEEDED ? <p className="error">Cần đúng {TICKETS_NEEDED} bàn tính điểm, hiện có {playing}. Chưa tạo được phiếu.</p>
          : <p>In khổ A5, tỉ lệ 100%. Sau khi gửi phiếu, đừng thêm, bớt hay đánh số lại bàn, vì bàn sẽ nhận phiếu khác. Đổi tên bàn thì phiếu vẫn đúng, nhưng tên đã in sẽ cũ.</p>}
        {error && <p className="error" role="status">{error}</p>}
      </div>
      {tables.length === 0 && <p className="plain">Chưa có bàn nào. Tạo bàn ở trang Chuẩn bị trước.</p>}
      {sheets.map((sheet, i) => (
        <div className="sheet" key={i}>
          {sheet.map((t) => (
            <article key={t.table_no}>
              <h1 style={{ fontSize: `${Math.min(21, 92 / (t.name.length * 0.58))}mm` }}>{t.name}</h1>
              <div className="code" dangerouslySetInnerHTML={{ __html: codes[t.token] ?? "" }} />
              <p>Chờ hiệu lệnh MC rồi quét</p>
            </article>
          ))}
        </div>
      ))}
    </div>
  );
}
