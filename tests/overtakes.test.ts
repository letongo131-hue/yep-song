import { test } from "node:test";
import assert from "node:assert/strict";
import { plan, spot, steps } from "../src/screen/overtakes.ts";
import type { Standing } from "../src/lib/types.ts";

/** Tables listed best first, before and after the round. */
function table(before: number[], after: number[]): Standing[] {
  return after.map((no, i) => ({ table_no: no, name: `Bàn ${no}`, rank: i + 1, total: 5000 - i * 10, prev_rank: before.indexOf(no) + 1, prev_total: 4000 - before.indexOf(no) * 10, base: 500, speed: 0, bonus: 0, streak: 1 }));
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.02, `${a} is not ${b}`);
const cases: [string, number[], number[]][] = [
  ["table 6 takes 5th place", [1, 2, 3, 4, 5, 6, 7], [1, 2, 3, 4, 6, 5, 7]],
  ["last becomes first", [1, 2, 3, 4, 5, 6, 7], [5, 1, 2, 3, 4, 6, 7]],
  ["five new leaders", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]],
  ["nothing changes", [1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 6]],
];

test("the example is a single overtake", () => assert.deepEqual(steps([1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 6, 5]), [[[6, 5]]]));
for (const [name, before, after] of cases) test(`${name}: old order, then new order, without a jump`, () => {
  const c = plan(table(before, after), 3.8);
  assert.deepEqual(c.start.slice(0, 5), before.slice(0, 5));
  assert.deepEqual(c.finish.slice(0, 5), after.slice(0, 5));
  assert.ok(c.dash <= 11.4, `the dash starts at ${c.dash}`);
  for (const no of c.start) {
    near(spot(c, no, 0).slot, c.start.indexOf(no));
    near(spot(c, no, c.dash).slot, c.finish.indexOf(no));
    let last = spot(c, no, 0);
    for (let t = 1 / 60; t < c.dash + 4; t += 1 / 60) {
      const p = spot(c, no, t);
      assert.ok(Math.abs(p.x - last.x) < 2 && Math.abs(p.lane - last.lane) < 0.12 && Math.abs(p.alpha - last.alpha) < 0.12, `table ${no} jumps at ${t.toFixed(2)} s`);
      last = p;
    }
  }
});
test("the overtaking boat is clear in front while it changes lanes", () => {
  const c = plan(table([1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 6, 5]), 3.8), { at } = c.passes[0];
  assert.ok(spot(c, 6, at).x - spot(c, 5, at).x > 15);
});
test("no earlier scores: the leaders start in their places", () => {
  const c = plan(table([1, 2, 3, 4, 5], [3, 1, 2, 5, 4]).map((t) => ({ ...t, prev_total: 0 })), 3.2);
  assert.deepEqual(c.start, [3, 1, 2, 5, 4]);
  assert.equal(c.passes.length, 0);
});
