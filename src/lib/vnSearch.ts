// Vietnamese name search that runs on the phone, so results appear without a network trip.
// Accents never hide a match; they only move the closest spelling to the top.

export type Person = { id: string; name: string; dept?: string | null }; // dept comes only when two people share a name
type Entry = { person: Person; raw: string[]; plain: string[]; joined: string };

const lower = (s: string) => s.normalize("NFC").toLowerCase();

/** "Nguyễn Đức Thiện" -> "nguyen duc thien" */
export const strip = (s: string) =>
  lower(s).normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");

const words = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export function buildIndex(people: Person[]): Entry[] {
  return people.map((person) => {
    const raw = words(lower(person.name));
    const plain = raw.map(strip);
    return { person, raw, plain, joined: plain.join("") };
  });
}

/** Pair every typed word with a different word of the name; the best pairing is the one most in order. */
function pair(q: string[], name: string[]): number[] | null {
  let best: number[] | null = null;
  let bestJumps = Infinity;
  const walk = (i: number, used: number[], jumps: number) => {
    if (jumps >= bestJumps) return;
    if (i === q.length) { best = [...used]; bestJumps = jumps; return; }
    for (let j = 0; j < name.length; j++) {
      if (used.includes(j) || !name[j].startsWith(q[i])) continue;
      const next = i === 0 ? 0 : used[i - 1] + 1;
      const cost = j === next ? 0 : j > next ? 1 : 10;
      walk(i + 1, [...used, j], jumps + cost);
    }
  };
  walk(0, [], 0);
  return best;
}

export function search(index: Entry[], query: string, limit = 8): { results: Person[]; total: number } {
  const rawQ = words(lower(query)).slice(0, 8);
  if (rawQ.length === 0) return { results: [], total: 0 };
  const q = rawQ.map(strip);
  const hits: { p: Person; order: number; whole: number; accent: number }[] = [];

  for (const e of index) {
    const m = pair(q, e.plain);
    if (m) {
      let order = 0, whole = 0, accent = 0;
      m.forEach((j, i) => {
        const next = i === 0 ? 0 : m[i - 1] + 1;
        order += j === next ? 0 : j > next ? 1 : 10;
        if (e.plain[j] === q[i]) whole++;
        if (rawQ[i] !== q[i] && e.raw[j].startsWith(rawQ[i])) accent++;
      });
      hits.push({ p: e.person, order, whole, accent });
    } else if (q.length === 1 && q[0].length >= 4 && e.joined.includes(q[0])) {
      hits.push({ p: e.person, order: 50, whole: 0, accent: 0 }); // typed with no spaces
    }
  }
  hits.sort((a, b) =>
    b.whole - a.whole || a.order - b.order || b.accent - a.accent ||
    a.p.name.localeCompare(b.p.name, "vi") || (a.p.dept ?? "").localeCompare(b.p.dept ?? "", "vi"));
  return { results: hits.slice(0, limit).map((h) => h.p), total: hits.length };
}
