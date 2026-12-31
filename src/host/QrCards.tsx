import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { HostTable } from "../lib/types";
import { downloadPdf, downloadZip } from "./qr-files";
import { site } from "./ui";

/** The QR codes to print: 4 x 4 cm files, or A6 cards with four on each A4 sheet. */
export function QrCards({ tables }: { tables: HostTable[] }) {
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const pdf = async () => { setBusy(true); setError(""); try { await downloadPdf(tables); } catch { setError("Chưa tạo được file. Tải lại trang rồi thử lại."); } setBusy(false); };
  const key = tables.map((t) => t.token).join();
  useEffect(() => {
    let alive = true;
    void Promise.all(tables.map(async (t) => [t.token, await QRCode.toString(`${site()}#/join/${t.token}`, { type: "svg", errorCorrectionLevel: "M", margin: 0 })] as const))
      .then((all) => { if (alive) setCodes(Object.fromEntries(all)); });
    return () => { alive = false; };
  }, [key]);
  const temporary = !location.protocol.startsWith("https") || /^(localhost|127\.|10\.|192\.168\.)/.test(location.hostname);
  const sheets = Array.from({ length: Math.ceil(tables.length / 4) }, (_, i) => tables.slice(i * 4, i * 4 + 4));
  return (
    <div className="qr">
      <div className="bar">
        <a href="#/">Quay lại</a>
        <button className="main" disabled={busy || tables.length === 0} onClick={() => void pdf()}>{busy ? "Đang tạo…" : "Tải PDF mã 4 × 4 cm"}</button>
        <button disabled={tables.length === 0} onClick={() => downloadZip(tables)}>Tải từng mã (SVG)</button>
        <button disabled={tables.length === 0} onClick={() => window.print()}>In thẻ A6</button>
        {temporary ? <p className="error">Đây là địa chỉ thử ({location.host}). Chỉ in thẻ từ địa chỉ web chính thức, vì địa chỉ nằm trong mã.</p>
          : <p>Mã sẽ mở {site()}. In khổ A4, tỉ lệ 100%. Chừa viền trắng ít nhất 4 mm quanh mỗi mã.</p>}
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
