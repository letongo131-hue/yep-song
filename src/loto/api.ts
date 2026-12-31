import { rpc } from "../lib/supabase";
import type { Fail, Game } from "../lib/types";
import { client } from "../host/api";

type Reply = { ok: true } | Fail;
export type LotoTable = { table_no: number; ticket: number; rows: number[][]; have: number[] };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The database allows one action a second, so a quick second press waits its turn. */
async function send(fn: string, args: Record<string, unknown>): Promise<Reply> {
  for (let i = 0; ; i++) {
    const r = await rpc<Reply>(client, fn, args);
    if (r.ok || r.error !== "TOO_FAST" || i >= 4) return r;
    await wait(300);
  }
}
export const loto = {
  state: () => rpc<{ ready: boolean; tickets: LotoTable[] }>(client, "host_loto_state"),
  setGame: (g: Game) => send("host_set_game", { p_game: g }),
  endEvent: (ended: boolean) => send("host_end_event", { p_ended: ended }),
  load: (rows: unknown[], max: number) => send("host_loto_load", { p_rows: rows, p_max: max }),
  start: (v: number) => send("host_loto_start", { p_version: v }),
  call: (n: number, v: number) => send("host_loto_call", { p_number: n, p_version: v }),
  undo: (v: number) => send("host_loto_undo", { p_version: v }),
  allow: (table: number, v: number) => send("host_loto_allow", { p_table: table, p_version: v }),
  next: (v: number) => send("host_loto_continue", { p_version: v }),
  close: (v: number) => send("host_loto_close", { p_version: v }),
  reset: () => send("host_loto_reset", { p_confirm: "RESET" }),
};

export function explainLoto(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  const known: Record<string, string> = {
    ROUND_OPEN: "Vòng này đang đoán hoặc đã khoá đáp án. Công bố ca sĩ, hoặc dùng “Đoán lại vòng này”, rồi hãy chuyển.",
    NEEDS_54_TABLES: "Lô tô cần đúng 54 bàn, kể cả bàn dự phòng. Kiểm tra ở trang Chuẩn bị.",
    TICKETS_MISSING: "Phiếu chưa khớp với danh sách bàn. Tải lại trang rồi thử lại.",
    ALREADY_CALLED: "Số này đã gọi rồi.", BAD_NUMBER: "Số này không có trong bộ số.",
    STALE: "Trang vừa cập nhật. Kiểm tra lại rồi bấm lần nữa.", NOT_ALLOWED: "Bước này chưa làm được lúc này.",
    TOO_FAST: "Bấm hơi nhanh, thử lại nhé.", NOT_HOST: "Tài khoản này chưa có quyền điều khiển.",
  };
  return known[m] ?? "Chưa gửi được. Kiểm tra mạng rồi thử lại.";
}
