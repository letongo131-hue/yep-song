// The Free plan has no backups. Table scores (no employee names) are kept in this browser after every round.
import type { ScreenView, Standing } from "../lib/types";
const KEY = "yep-song-results";
type Saved = Record<string, Standing[]>;

export function savedResults(): Saved { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; } }
export function saveResults(v: ScreenView) {
  if (!v.standings || v.round_no === 0) return;
  try { localStorage.setItem(KEY, JSON.stringify({ ...savedResults(), [v.round_no]: v.standings })); } catch { /* storage full or refused */ }
}
export function clearResults() { try { localStorage.removeItem(KEY); } catch { /* nothing saved */ } }

export function downloadResults() {
  const saved = savedResults(), rounds = Object.keys(saved).map(Number).sort((a, b) => a - b);
  const last = saved[rounds[rounds.length - 1]];
  if (!last) return false;
  // A leading = + - @ would run as a formula in Excel
  const cell = (x: string | number) => { const s = String(x); return `"${(/^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
  const lines = [["Hạng", "Số bàn", "Tên bàn", "Tổng điểm", ...rounds.map((r) => `Vòng ${r}`)], ...last.map((t) => [t.rank, t.table_no, t.name, t.total,
    ...rounds.map((r) => { const s = saved[r].find((x) => x.table_no === t.table_no); return s ? (s.base ?? 0) + (s.speed ?? 0) + (s.bonus ?? 0) : ""; })])];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\uFEFF" + lines.map((l) => l.map(cell).join(",")).join("\r\n")], { type: "text/csv" }));
  a.download = `ket-qua-vong-${rounds[rounds.length - 1]}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return true;
}
