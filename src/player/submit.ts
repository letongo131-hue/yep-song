import { useEffect, useRef, useState } from "react";
import type { CaptainState } from "../lib/types";
import { submitAnswer } from "./api";

export type Pending = { round: number; opened: string | null; employee: string };

/**
 * Sends the final answer and keeps trying every second until 1 s after time.
 * The database keeps the first answer that arrives, so overlapping tries are safe.
 */
export function useSubmit(o: {
  token: string; device: string; state: CaptainState | null; now: () => number;
  accepted: () => void; refused: (error: string) => void;
}) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [slow, setSlow] = useState(false);
  const latest = useRef(o);
  latest.current = o;
  const s = o.state;
  const current = pending && s && pending.round === s.round_no && pending.opened === s.starts_at && !s.answer ? pending : null;

  useEffect(() => {
    if (!current) return;
    let done = false, flying = 0;
    setSlow(false);
    const attempt = async () => {
      const { token, device, state, now } = latest.current;
      if (done || flying >= 3) return;
      if (state?.ends_at && now() > Date.parse(state.ends_at) + 1000) return; // the server would refuse it now
      flying++;
      try {
        const r = await submitAnswer(token, device, current.employee);
        if (done) return;
        if (r.ok) { done = true; latest.current.accepted(); }
        else if (r.error !== "NOT_OPEN") { done = true; setPending(null); latest.current.refused(r.error); }
      } catch { /* the next tick tries again */ } finally { flying--; }
    };
    void attempt();
    const id = setInterval(() => { setSlow(true); void attempt(); }, 1000);
    return () => { done = true; clearInterval(id); };
  }, [current]);

  return { pending: current, slow, send: (employee: string) => s && setPending({ round: s.round_no, opened: s.starts_at, employee }) };
}
