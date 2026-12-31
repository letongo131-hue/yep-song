import { hostClient, rpc } from "../lib/supabase";
import type { ActionReply, Fail, HostState, Submitted } from "../lib/types";

export const client = hostClient();
export type Employee = { id: string; name: string; dept: string };
export type Action = "open_login" | "close_login" | "start_performance" | "start_anyway" | "open_guessing" | "show_hint" | "lock"
  | "reveal" | "undo_reveal" | "leaderboard" | "finale" | "finish" | "restart_round";

export const api = {
  state: (signal: AbortSignal) => rpc<HostState>(client, "host_get_state", {}, signal),
  screens: () => rpc<number>(client, "host_get_screens"),
  employees: () => rpc<Employee[]>(client, "host_get_directory"),
  release: (table: number) => rpc<null>(client, "host_release_table", { p_table: table }),
  setTableOn: (table: number, on: boolean) => rpc<{ ok: boolean }>(client, "host_set_table_on", { p_table: table, p_on: on }),
  submitFor: (table: number, employee: string) => rpc<Submitted | Fail>(client, "host_submit_for", { p_table: table, p_employee: employee }),
  importEmployees: (rows: { name: string; dept: string }[]) => rpc<number>(client, "host_import_employees", { p_rows: rows }),
  saveTables: (rows: { table_no: number; name: string; competing: boolean }[]) => rpc<number>(client, "host_save_tables", { p_rows: rows }),
  saveRound: (r: { round: number; mascot: string; mascotUrl: string; singer: string; photoUrl: string; hint1: string; hint2: string }) =>
    rpc<null>(client, "host_save_round", {
      p_round: r.round, p_mascot: r.mascot, p_mascot_url: r.mascotUrl || null, p_singer: r.singer,
      p_photo_url: r.photoUrl || null, p_hint1: r.hint1, p_hint2: r.hint2,
    }),
  reset: () => rpc<null>(client, "host_reset", { p_confirm: "RESET" }),
  purge: () => rpc<null>(client, "host_purge_people", { p_confirm: "DELETE" }),
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The database allows one action a second, so a quick second press waits its turn instead of failing. */
export async function act(action: Action, version: number): Promise<ActionReply> {
  for (let i = 0; ; i++) {
    const r = await rpc<ActionReply>(client, "host_action", { p_action: action, p_version: version });
    if (r.ok || r.error !== "TOO_FAST" || i >= 3) return r;
    await wait(400);
  }
}

export function explain(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (m.startsWith("DUPLICATE_PERSON")) return `Trùng cả tên và phòng ban: ${m.replace(/^DUPLICATE_PERSON:\s*/, "")}. Ghi rõ hơn ở cột dept, ví dụ "Kế toán HN" và "Kế toán HCM", rồi nhập lại.`;
  const known: Record<string, string> = {
    SINGER_MISSING: "Danh sách mới thiếu ca sĩ đã chọn cho một vòng. Thêm người đó vào file, hoặc đổi ca sĩ trước.",
    GAME_RUNNING: "Trò chơi đang chạy nên không sửa được danh sách. Làm lại từ đầu rồi hãy sửa.",
    ROUND_SCORED: "Vòng này đã có điểm. Hoàn tác công bố trước, rồi sửa ca sĩ.",
    NOT_HOST: "Tài khoản này chưa có quyền điều khiển.",
    NOT_COMPETING: "Bàn này không tính điểm.", CLOSED: "Đã hết giờ nhận đáp án.", NOT_OPEN: "Chưa mở đoán.",
    UNKNOWN_EMPLOYEE: "Không có người này trong danh sách.", NOT_ALLOWED: "Bước này chưa làm được lúc này.", TOO_FAST: "Bấm hơi nhanh, thử lại nhé.",
  };
  return known[m] ?? "Chưa gửi được. Kiểm tra mạng rồi thử lại.";
}
