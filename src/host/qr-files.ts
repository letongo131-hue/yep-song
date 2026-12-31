// QR codes as files for printing. Each code measures exactly 4 x 4 cm, without its white border.
import QRCode from "qrcode";
import type { HostTable } from "../lib/types";
import { site } from "./ui";

const CODE = 40, COLS = 4, ROWS = 5, PAGE_W = 210, PAGE_H = 297; // mm
const PT = 72 / 25.4;
const link = (t: HostTable) => `${site()}#/join/${t.token}`;
const matrix = (t: HostTable) => QRCode.create(link(t), { errorCorrectionLevel: "M" }).modules;
const bytes = (s: string) => new TextEncoder().encode(s);

function save(parts: Uint8Array[], type: string, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(parts as BlobPart[], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}

/** The table's name as a picture, so every Vietnamese accent prints whatever fonts the print shop has. */
async function label(name: string) {
  const c = document.createElement("canvas"), g = c.getContext("2d")!;
  c.width = 1100; c.height = 200;                       // 48 x 8.7 mm at about 580 dpi
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#000"; g.textAlign = "center"; g.textBaseline = "middle";
  let size = 150;
  do g.font = `800 ${size}px Phudu, "Be Vietnam Pro", sans-serif`; while (g.measureText(name).width > c.width - 20 && (size -= 4) > 40);
  g.fillText(name, c.width / 2, c.height / 2 + 8);
  const blob = await new Promise<Blob>((done) => c.toBlob((b) => done(b!), "image/jpeg", 0.92));
  return { data: new Uint8Array(await blob.arrayBuffer()), w: c.width, h: c.height };
}

/** A4 sheets, 20 codes on each, with cutting lines. Drawn as shapes, so the size does not depend on print settings in the browser. */
export async function qrPdf(tables: HostTable[]): Promise<Uint8Array[]> {
  await document.fonts.load('800 40px Phudu', "Bàn Ễ1");
  const out: Uint8Array[] = [], at: number[] = [];
  let length = 0;
  const put = (b: Uint8Array | string) => { const x = typeof b === "string" ? bytes(b) : b; out.push(x); length += x.length; };
  const object = (n: number, head: string, body?: Uint8Array) => {
    at[n] = length;
    if (!body) { put(`${n} 0 obj\n${head}\nendobj\n`); return; }
    put(`${n} 0 obj\n<< ${head} /Length ${body.length} >>\nstream\n`); put(body); put("\nendstream\nendobj\n");
  };
  const n = (mm: number) => (mm * PT).toFixed(3);
  const cellW = PAGE_W / COLS, cellH = PAGE_H / ROWS, per = COLS * ROWS, pages = Math.ceil(tables.length / per);
  put("%PDF-1.4\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>");
  object(2, `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i * 2} 0 R`).join(" ")}] >>`);
  const firstLabel = 3 + pages * 2;
  for (let p = 0; p < pages; p++) {
    const some = tables.slice(p * per, (p + 1) * per);
    let draw = `0.72 G 0.4 w [3 3] 0 d\n`;
    for (let c = 1; c < COLS; c++) draw += `${n(c * cellW)} 0 m ${n(c * cellW)} ${n(PAGE_H)} l S\n`;
    for (let r = 1; r < ROWS; r++) draw += `0 ${n(r * cellH)} m ${n(PAGE_W)} ${n(r * cellH)} l S\n`;
    draw += "0 g\n";
    some.forEach((t, i) => {
      const m = matrix(t), one = CODE / m.size, left = (i % COLS) * cellW + (cellW - CODE) / 2, top = PAGE_H - Math.floor(i / COLS) * cellH - 5;
      for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) {
        if (!m.get(y, x)) continue;
        let run = 1;
        while (x + run < m.size && m.get(y, x + run)) run++;
        draw += `${n(left + x * one)} ${n(top - (y + 1) * one)} ${n(run * one)} ${n(one)} re\n`;
        x += run;
      }
      draw += `f\nq ${n(48)} 0 0 ${n(48 * 200 / 1100)} ${n((i % COLS) * cellW + (cellW - 48) / 2)} ${n(top - CODE - 4 - 48 * 200 / 1100)} cm /L${i} Do Q\n`;
    });
    object(3 + p * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(PAGE_W)} ${n(PAGE_H)}] /Contents ${4 + p * 2} 0 R /Resources << /XObject << ${some.map((_, i) => `/L${i} ${firstLabel + p * per + i} 0 R`).join(" ")} >> >> >>`);
    object(4 + p * 2, "", bytes(draw));
  }
  for (let i = 0; i < tables.length; i++) {
    const l = await label(tables[i].name);
    object(firstLabel + i, `/Type /XObject /Subtype /Image /Width ${l.w} /Height ${l.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, l.data);
  }
  const xref = length;
  put(`xref\n0 ${at.length}\n0000000000 65535 f \n${at.slice(1).map((x) => `${String(x).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${at.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return out;
}

const CRC = Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** One SVG for each table, 4 x 4 cm, for placing in a design. Vector, so it stays sharp. */
export function qrZip(tables: HostTable[]): Uint8Array[] {
  const local: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const t of tables) {
    const m = matrix(t);
    let d = "";
    for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (m.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
    const body = bytes(`<svg xmlns="http://www.w3.org/2000/svg" width="${CODE}mm" height="${CODE}mm" viewBox="0 0 ${m.size} ${m.size}" shape-rendering="crispEdges"><path d="M0 0h${m.size}v${m.size}H0z" fill="#fff"/><path d="${d}"/></svg>`);
    const name = bytes(`ban-${String(t.table_no).padStart(2, "0")}.svg`), sum = crc(body);
    const shared = (v: DataView, o: number) => { // the fields both headers have in common
      v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 4, 0, true); v.setUint16(o + 6, 0, true); v.setUint16(o + 8, 0x21, true);
      v.setUint32(o + 10, sum, true); v.setUint32(o + 14, body.length, true); v.setUint32(o + 18, body.length, true); v.setUint16(o + 22, name.length, true);
    };
    const a = new DataView(new ArrayBuffer(30)), b = new DataView(new ArrayBuffer(46));
    a.setUint32(0, 0x04034b50, true); shared(a, 4);
    b.setUint32(0, 0x02014b50, true); b.setUint16(4, 20, true); shared(b, 6); b.setUint32(42, offset, true);
    local.push(new Uint8Array(a.buffer), name, body);
    central.push(new Uint8Array(b.buffer), name);
    offset += 30 + name.length + body.length;
  }
  const size = central.reduce((s, x) => s + x.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, tables.length, true); end.setUint16(10, tables.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return [...local, ...central, new Uint8Array(end.buffer)];
}

export const downloadPdf = async (tables: HostTable[]) => save(await qrPdf(tables), "application/pdf", "ma-qr-4x4cm.pdf");
export const downloadZip = (tables: HostTable[]) => save(qrZip(tables), "application/zip", "ma-qr-4x4cm-tung-ban.zip");
