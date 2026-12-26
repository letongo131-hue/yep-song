import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { HostTable } from "../lib/types";
import { site } from "./ui";

/** A6 cards, four on each A4 sheet. */
export function QrCards({ tables }: { tables: HostTable[] }) {
  const [codes, setCodes] = useState<Record<string, string>>({});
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
        <button className="main" onClick={() => window.print()}>In {tables.length} thẻ</button>
        {temporary ? <p className="error">Đây là địa chỉ thử ({location.host}). Chỉ in thẻ từ địa chỉ web chính thức, vì địa chỉ nằm trong mã.</p>
          : <p>Mã sẽ mở {site()}. In khổ A4, tỉ lệ 100%, không lề.</p>}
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
