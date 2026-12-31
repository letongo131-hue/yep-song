// Small PDF and ZIP writers for the files the host prints or sends. No dependency.
const PT = 72 / 25.4;
export const mm = (x: number) => (x * PT).toFixed(3);
export const bytes = (s: string) => new TextEncoder().encode(s);

export function save(parts: Uint8Array[], type: string, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(parts as BlobPart[], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}

/** A PDF whose object 1 is the catalogue. Write objects in any order, then call end(). */
export function pdfWriter() {
  const out: Uint8Array[] = [], at: number[] = [];
  let length = 0;
  const put = (b: Uint8Array | string) => { const x = typeof b === "string" ? bytes(b) : b; out.push(x); length += x.length; };
  const object = (n: number, head: string, body?: Uint8Array) => {
    at[n] = length;
    if (!body) { put(`${n} 0 obj\n${head}\nendobj\n`); return; }
    put(`${n} 0 obj\n<< ${head} /Length ${body.length} >>\nstream\n`); put(body); put("\nendstream\nendobj\n");
  };
  put("%PDF-1.4\n");
  const end = () => {
    const xref = length;
    put(`xref\n0 ${at.length}\n0000000000 65535 f \n${at.slice(1).map((x) => `${String(x).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${at.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return out;
  };
  return { object, end };
}

const CRC = Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** An uncompressed ZIP. */
export function zip(files: { name: string; body: Uint8Array }[]): Uint8Array[] {
  const local: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const { body } = f, name = bytes(f.name), sum = crc(body);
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
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return [...local, ...central, new Uint8Array(end.buffer)];
}
