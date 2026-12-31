// Lô tô tickets to print: one A5 page for each table. They hold numbers and a table name only, never a QR code or its link.
import "@fontsource/be-vietnam-pro/800.css";
import { bytes, mm as n, pdfWriter, save, zip } from "../host/files";
import { column } from "./grid";
import { MAX, assignTickets, type Holder, type Ticket } from "./tickets";

const W = 148, H = 210, CELL_W = 14.7, CELL_H = 18, GAP = 3.4, LEFT = (W - CELL_W * 9) / 2, TOP = 31; // mm
const DIGIT = 14, TALL = DIGIT * 0.84, WIDEST = 12;       // size of a number, in mm: the widest pair stays clear of the lines
const INK = "#0b5c8a", TEXT = '"Be Vietnam Pro", sans-serif', TITLE = `Phudu, ${TEXT}`;

type Picture = { data: Uint8Array; w: number; h: number };
/** Text as a picture, so accents and digits print the same whatever fonts the printer has. `box` is in mm. */
async function picture(text: string, font: string, size: number, box: [number, number], color: string, dpmm: number): Promise<Picture> {
  const c = document.createElement("canvas"), g = c.getContext("2d")!;
  c.width = Math.round(box[0] * dpmm); c.height = Math.round(box[1] * dpmm);
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "alphabetic";
  let px = size * dpmm;
  do g.font = `800 ${px}px ${font}`; while (g.measureText(text).width > c.width && (px *= 0.97) > 10);
  const m = g.measureText(text.length === 1 ? "0" : text);       // digits share one baseline
  g.fillText(text, c.width / 2, (c.height + m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  const blob = await new Promise<Blob>((done) => c.toBlob((b) => done(b!), "image/jpeg", 0.92));
  return { data: new Uint8Array(await blob.arrayBuffer()), w: c.width, h: c.height };
}

const NAME: [number, number] = [132, 17], LINE: [number, number] = [132, 6];
type Shared = { digits: Picture[]; wide: number[]; rule: Picture; foot: Picture };
let ready: Promise<Shared> | null = null;
const shared = () => (ready ??= (async () => {
  await Promise.all([document.fonts.load("800 40px Phudu", "BÀN Ễ1"), document.fonts.load('800 40px "Be Vietnam Pro"', "0Ếố")]);
  const g = document.createElement("canvas").getContext("2d")!;
  g.font = `800 100px ${TITLE}`;
  const natural = [..."0123456789"].map((d) => g.measureText(d).width / 100);
  const size = Math.min(DIGIT, WIDEST / (2 * Math.max(...natural))), wide = natural.map((w) => w * size);
  const digits: Picture[] = [];
  for (const [i, w] of wide.entries()) digits.push(await picture(String(i), TITLE, size, [w * 1.001, TALL], "#0d0d0d", 20));
  return {
    digits, wide,
    rule: await picture("Phiếu Lô tô · đủ 5 số một hàng ngang là thắng", TEXT, 4.3, LINE, "#222", 16),
    foot: await picture(`Số từ 1 đến ${MAX}. Mỗi bàn dùng một phiếu này cho cả phiếu giấy và điện thoại. Mẫu 2`, TEXT, 3.1, LINE, "#444", 16),
  };
})());

function drawTicket(t: Ticket, wide: number[]) {
  const box = (x: number, top: number, w: number, h: number) => `${n(x)} ${n(H - top - h)} ${n(w)} ${n(h)}`;
  const image = (id: string, x: number, top: number, w: number, h: number) => `q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(H - top - h)} cm /${id} Do Q\n`;
  let d = image("N", (W - NAME[0]) / 2, 5, ...NAME) + image("R", (W - LINE[0]) / 2, 23, ...LINE), hidden = "";
  // gold line under the name, as on the invitation
  d += `0.93 0.69 0.27 rg ${box(W / 2 - 17, 22, 34, 0.7)} re f\n`;
  t.blocks.forEach((block, b) => {
    const top = TOP + b * (CELL_H * 3 + GAP);
    d += `0.78 0.91 0.97 rg ${box(LEFT, top, CELL_W * 9, CELL_H * 3)} re f\n1 g\n`;
    let numbers = "";
    block.forEach((row, r) => row.forEach((x) => {
      const left = LEFT + column(x, MAX) * CELL_W, y = top + r * CELL_H, text = String(x);
      d += `${box(left, y, CELL_W, CELL_H)} re f\n`;
      let at = left + (CELL_W - [...text].reduce((sum, c) => sum + wide[+c], 0)) / 2;
      for (const c of text) { numbers += image(`D${c}`, at, y + (CELL_H - TALL) / 2, wide[+c], TALL); at += wide[+c]; }
      hidden += `1 0 0 1 ${n(left + 2)} ${n(H - y - 12)} Tm (${text}) Tj\n`;   // invisible, so the file can be searched and checked
    }));
    d += `${numbers}0.043 0.361 0.541 RG ${n(0.5)} w\n`;
    for (let i = 0; i <= 9; i++) d += `${n(LEFT + i * CELL_W)} ${n(H - top)} m ${n(LEFT + i * CELL_W)} ${n(H - top - CELL_H * 3)} l S\n`;
    for (let i = 0; i <= 3; i++) d += `${n(LEFT - 0.25)} ${n(H - top - i * CELL_H)} m ${n(LEFT + CELL_W * 9 + 0.25)} ${n(H - top - i * CELL_H)} l S\n`;
  });
  return `${d}${image("F", (W - LINE[0]) / 2, 201, ...LINE)}BT 3 Tr /T 20 Tf\n${hidden}ET\n`;
}

export async function ticketPdf(pages: { table: Holder; ticket: Ticket }[]): Promise<Uint8Array[]> {
  const s = await shared(), { object, end } = pdfWriter();
  const draw = (id: number, p: Picture) =>
    object(id, `/Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, p.data);
  object(1, "<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>");
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${16 + i * 3} 0 R`).join(" ")}] >>`);
  object(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  s.digits.forEach((p, i) => draw(4 + i, p));
  draw(14, s.rule); draw(15, s.foot);
  const common = `${s.digits.map((_, i) => `/D${i} ${4 + i} 0 R`).join(" ")} /R 14 0 R /F 15 0 R`;
  for (const [i, { table, ticket }] of pages.entries()) {
    const id = 16 + i * 3;
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(W)} ${n(H)}] /Contents ${id + 1} 0 R /Resources << /Font << /T 3 0 R >> /XObject << ${common} /N ${id + 2} 0 R >> >> >>`);
    object(id + 1, "", bytes(drawTicket(ticket, s.wide)));
    draw(id + 2, await picture(table.name.toLocaleUpperCase("vi"), TITLE, 15, NAME, INK, 14));
  }
  return end();
}

const join = (parts: Uint8Array[]) => {
  const all = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
  parts.reduce((at, x) => (all.set(x, at), at + x.length), 0);
  return all;
};
export async function ticketZip(pages: { table: Holder; ticket: Ticket }[]) {
  const files: { name: string; body: Uint8Array }[] = [];
  for (const p of pages) files.push({ name: `ban-${String(p.table.table_no).padStart(2, "0")}-phieu-lo-to.pdf`, body: join(await ticketPdf([p])) });
  return zip(files);
}
const pagesFor = (tables: Holder[]) => { const p = assignTickets(tables); if (!p) throw new Error("NEEDS_52_TABLES"); return p; };
export const downloadTicketPdf = async (tables: Holder[]) => save(await ticketPdf(pagesFor(tables)), "application/pdf", "phieu-lo-to-tat-ca.pdf");
export const downloadTicketZip = async (tables: Holder[]) => save(await ticketZip(pagesFor(tables)), "application/zip", "phieu-lo-to-tung-ban.zip");
