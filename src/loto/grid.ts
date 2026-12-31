/** Which of the nine columns a number is printed in: 1-9, 10-19 ... 80-90. */
export const column = (n: number) => (n === 90 ? 8 : Math.floor(n / 10));
/** A row of five numbers as nine cells. */
export function grid(row: number[]): (number | null)[] {
  const cells: (number | null)[] = Array(9).fill(null);
  for (const n of row) cells[column(n)] = n;
  return cells;
}
