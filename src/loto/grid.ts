/** Which of the nine columns a number is printed in: 1-9, 10-19 ... 80-90. With fewer numbers, nine even columns. */
export function column(n: number, max: number) {
  if (max === 90) return n === 90 ? 8 : Math.floor(n / 10);
  let c = 0;
  while (n > Math.round(((c + 1) * max) / 9)) c++;
  return c;
}
/** A row of five numbers as nine cells. */
export function grid(row: number[], max: number): (number | null)[] {
  const cells: (number | null)[] = Array(9).fill(null);
  for (const n of row) cells[column(n, max)] = n;
  return cells;
}
