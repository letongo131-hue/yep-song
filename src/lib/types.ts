// Shapes returned by the public functions in supabase/migrations.
export type Phase = "waiting" | "lobby" | "performing" | "guessing" | "locked" | "revealed" | "leaderboard" | "finale" | "finished";
export type Fail = { ok: false; error: string };

export type LoginStatus = { ok: true; open: boolean; table_no: number; name: string; taken: boolean };
export type Joined = { ok: true; table_no: number; name: string };
export type Submitted = { ok: true; repeat: boolean; employee_id: string; elapsed_ms: number };

export type Clocked = { server_now: string; version: number; phase: Phase; round_no: number; starts_at: string | null; ends_at: string | null };

export type Game = "song" | "loto";
export type LotoWinner = { table_no: number; name: string; row_no: number; numbers: number[]; seq: number };
export type LotoView = {
  phase: "ready" | "playing" | "won" | "closed"; run: number; version: number;
  max: number;                // numbers run from 1 to this
  calls: number[];            // in the order they were called
  winners: LotoWinner[];      // seq is the call that filled the row
};
/** Missing until migration 0003 has run, so the pages work before and after it. */
type Event<L> = { active_game?: Game; ended?: boolean; loto?: L | null };

export type RoundResult = { correct: boolean; base: number; speed: number; streak: number; bonus: number; points: number };
export type CaptainState = Clocked & Event<LotoView & { rows: number[][] }> & {
  loto_next?: boolean;
  points?: number | null;     // instead of `standing`, for a table that holds no place
  ok: true; channel: string | null; table_no: number; table_name: string; competing: boolean;
  mascot_name: string | null; hint1: string | null; hint2: string | null;
  answer: { employee_id: string; elapsed_ms: number } | null;
  result: RoundResult | null;
  standing: { rank: number; total: number } | null;
  past_singers: string[];
};

export type Lantern = { table_no: number; name: string; joined: boolean; online: boolean };
export type Standing = {
  table_no: number; name: string; rank: number; total: number; prev_rank: number; prev_total: number;
  base: number | null; speed: number | null; bonus: number | null; streak: number | null;
};
export type ScreenView = Clocked & Event<LotoView & { near: number }> & {
  mascot_name: string | null; mascot_image_url: string | null; hint1: string | null; hint2: string | null;
  tables_total: number; attendance: Lantern[] | null; joined_count: number;
  submitted: { table_no: number; name: string }[];
  singer: { name: string; dept: string; photo_url: string | null } | null;
  correct_tables: number[] | null;
  standings: Standing[] | null;
};
export type ScreenState = ScreenView & { ok: true; channel: string | null };

export type HostRound = {
  round_no: number; mascot_name: string; mascot_image_url: string | null; singer_id: string; singer_name: string;
  singer_photo_url: string | null; hint1: string; hint2: string;
};
export type HostTable = { table_no: number; name: string; token: string; competing: boolean; joined: boolean; online: boolean; answered: boolean };
export type HostState = { screen: ScreenView; screen_key: string; rounds: HostRound[]; tables: HostTable[]; correct_so_far: number; employees: number;
  /** Tables that play without prizes, and those with a full Lô tô row. For the host's eyes only. */
  unranked?: { table_no: number; name: string; total: number }[]; loto_private?: LotoWinner[] };
export type ActionReply = { ok: true; version: number; phase: Phase; round_no: number } | (Fail & { missing?: number[]; version?: number });
