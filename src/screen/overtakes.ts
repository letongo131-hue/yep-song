// Works out how the boats get from last round's order to this round's, one overtake at a time.
// Everything here is a smooth function of time, so no boat ever jumps.
import type { Standing } from "../lib/types";

export type Pass = { at: number; by: number; over: number };
export type Course = { start: number[]; finish: number[]; passes: Pass[]; sweep: number; dash: number };
export type Spot = { slot: number; x: number; lane: number; alpha: number; text: number };

const LEADER = 118, GAP = 6, SURGE = 7;
const MOVE = 1, LEAD = 0.22;

const ease = (k: number) => { const c = Math.min(1, Math.max(0, k)); return c * c * c * (c * (c * 6 - 15) + 10); };
const bump = (t: number, width: number) => Math.exp(-((t / width) ** 2));

/** Neighbours swap until the order is right. Swaps that do not touch each other share a step. */
export function steps(start: number[], finish: number[]): [by: number, over: number][][] {
  const goal = new Map(finish.map((no, i) => [no, i])), order = [...start], out: [number, number][][] = [];
  for (;;) {
    const step: [number, number][] = [];
    for (let i = order.length - 1; i > 0; i--) {
      const over = order[i - 1], by = order[i];
      if (goal.get(by)! >= goal.get(over)!) continue;
      order[i - 1] = by; order[i] = over;
      step.push([by, over]);
      i--;
    }
    if (step.length === 0) return out;
    out.push(step);
  }
}

/** `sweep` is when the points have landed and the overtaking starts, in seconds. */
export function plan(all: Standing[], sweep: number): Course {
  const now5 = all.filter((t) => t.rank <= 5 && t.total > 0).sort((a, b) => a.rank - b.rank);
  const old5 = all.filter((t) => t.prev_rank <= 5 && t.prev_total > 0).sort((a, b) => a.prev_rank - b.prev_rank);
  // Without an earlier score there is nobody to overtake, so the leaders ride in together.
  if (old5.length === 0) { const order = now5.map((t) => t.table_no); return { start: order, finish: order, passes: [], sweep, dash: sweep }; }
  const start = [...old5, ...now5.filter((t) => !old5.includes(t))].map((t) => t.table_no);
  const finish = [...now5, ...old5.filter((t) => !now5.includes(t))].map((t) => t.table_no);
  const todo = steps(start, finish), every = Math.min(1.3, 5 / Math.max(1, todo.length));
  const passes = todo.flatMap((step, i) => step.map(([by, over]) => ({ at: sweep + 1.1 + i * every, by, over })));
  return { start, finish, passes, sweep, dash: todo.length ? sweep + 1.1 + (todo.length - 1) * every + 1 : sweep + 0.8 };
}

/** Where a boat is at time `t`: `x` and `lane` for the boat, `text` for how clearly its name shows. */
export function spot(c: Course, no: number, t: number): Spot {
  const first = c.start.indexOf(no), last = c.finish.indexOf(no);
  let slot = first, ahead = first, surge = 0, dim = 0;
  for (const p of c.passes) {
    const way = p.by === no ? -1 : p.over === no ? 1 : 0;
    if (!way) continue;
    // The boat pulls clear first and changes lanes after that, so the two never sail through each other.
    ahead += way * ease((t - p.at + LEAD) / MOVE + 0.5);
    slot += way * ease((t - p.at) / MOVE + 0.5);
    surge -= way * bump(t - p.at + 0.05, 0.6);
    if (way > 0) dim = Math.max(dim, bump(t - p.at, 0.42));
  }
  let x = LEADER - ahead * GAP + SURGE * Math.max(-1, Math.min(1.2, surge)), alpha = Math.min(1, Math.max(0, 6 - slot));
  // New challengers come in from behind once the points have landed.
  if (first >= 5) { const k = ease((t - c.sweep + 0.5) / 1.3); x -= 45 * (1 - k); alpha *= k; }
  if (last >= 5) { const k = ease((t - c.dash + 0.5) / 1.3); x -= 45 * k; alpha *= 1 - k; }
  else x += (155.5 - last * 0.9 - x) * ease((t - c.dash) / (1.9 + last * 0.27));
  return { slot, x, lane: Math.min(slot, 6), alpha, text: 1 - 0.8 * dim };
}
