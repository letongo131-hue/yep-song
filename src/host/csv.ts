/** Reads name,dept from a UTF-8 file. Accepts commas or semicolons, because Vietnamese Excel writes semicolons. */
export function readPeople(bytes: ArrayBuffer): { rows: { name: string; dept: string }[]; error?: string } {
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch {
    return { rows: [], error: "File không phải UTF-8 nên sẽ mất dấu. Trong Excel, chọn Lưu thành “CSV UTF-8”." };
  }
  text = text.replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/, 1)[0];
  const table = parse(text, first.includes(";") && !first.includes(",") ? ";" : ",").filter((r) => r.some((c) => c.trim()));
  const head = (table.shift() ?? []).map((c) => c.trim().toLowerCase());
  const n = head.indexOf("name"), d = head.indexOf("dept");
  if (n < 0 || d < 0) return { rows: [], error: "Dòng đầu tiên phải có hai cột tên là name và dept." };
  const rows = table.map((r) => ({ name: (r[n] ?? "").trim(), dept: (r[d] ?? "").trim() }));
  const empty = rows.findIndex((r) => !r.name);
  if (empty >= 0) return { rows: [], error: `Dòng ${empty + 2} thiếu tên.` };
  if (rows.length === 0) return { rows: [], error: "File chưa có ai." };
  return { rows };
}

function parse(s: string, sep: string): string[][] {
  const out: string[][] = [[]];
  let cell = "", quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) { out[out.length - 1].push(cell); cell = ""; }
    else if (c === "\n") { out[out.length - 1].push(cell.replace(/\r$/, "")); cell = ""; out.push([]); }
    else cell += c;
  }
  out[out.length - 1].push(cell);
  return out;
}
