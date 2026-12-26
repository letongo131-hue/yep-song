import { useEffect, useRef } from "react";
import type { Live } from "../lib/live";
import type { HostState } from "../lib/types";
import { act } from "./api";

/** Locks by itself once time is up plus 1 second, or as soon as every table has answered. The database has the last word. */
export function useAutoLock(s: HostState | null, live: Live<HostState>) {
  const latest = useRef(s);
  latest.current = s;
  const guessing = s?.screen.phase === "guessing";
  useEffect(() => {
    if (!guessing) return;
    let busy = false;
    const id = setInterval(async () => {
      const c = latest.current;
      if (busy || !c || c.screen.phase !== "guessing" || !c.screen.ends_at) return;
      const over = live.now() > Date.parse(c.screen.ends_at) + 1100;
      const playing = c.tables.filter((t) => t.competing);
      if (!over && !(playing.length > 0 && playing.every((t) => t.answered))) return;
      busy = true;
      try { await act("lock", c.screen.version); } catch { /* tried again in half a second */ }
      await live.refresh();
      busy = false;
    }, 500);
    return () => clearInterval(id);
  }, [guessing, live]);
}
