// The captain's own marks, kept on this phone so a reload does not lose them. A new game (run) starts clean.
import { useState } from "react";
import { store } from "../lib/device";

const KEY = "yep-song-loto-marks";
export const clearMarks = () => store.remove(KEY);
const read = (id: string): number[] => {
  try { const x = JSON.parse(store.get(KEY) ?? "null"); return x?.id === id && Array.isArray(x.marks) ? x.marks : []; } catch { return []; }
};

export function useMarks(id: string): [Set<number>, (n: number) => void] {
  const [all, setAll] = useState(() => ({ id, marks: new Set(read(id)) }));
  const now = all.id === id ? all : { id, marks: new Set(read(id)) };
  const toggle = (n: number) => {
    const marks = new Set(now.marks);
    if (!marks.delete(n)) marks.add(n);
    store.set(KEY, JSON.stringify({ id, marks: [...marks] }));
    setAll({ id, marks });
  };
  return [now.marks, toggle];
}
