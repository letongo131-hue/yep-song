// The 52 fixed tickets. Changing one number breaks the guarantee of a single first winner (tools/check-tickets.mjs).
import data from "./tickets.json";

export const TICKETS_NEEDED = 52;
export type Ticket = { ticket: number; blocks: number[][][] };
export type TicketRow = { row_no: number; numbers: number[] };
export const TICKETS: Ticket[] = data.tickets;
/** 1-9, 10-19 ... 80-90 */
export const column = (n: number) => (n === 90 ? 8 : Math.floor(n / 10));

export type Holder = { table_no: number; name: string; competing: boolean };
/** Who holds which ticket: competing tables in table order get tickets 1, 2, 3 ... Null unless there are exactly 52.
 *  The printed files and the database are both filled from this one function. */
export function assignTickets<T extends Holder>(tables: T[]): { table: T; ticket: Ticket }[] | null {
  const playing = tables.filter((t) => t.competing).sort((a, b) => a.table_no - b.table_no);
  return playing.length === TICKETS_NEEDED ? playing.map((table, i) => ({ table, ticket: TICKETS[i] })) : null;
}
/** Rows as the database takes them: 9 for each table. */
export const ticketRows = (tables: Holder[]) =>
  assignTickets(tables)?.flatMap(({ table, ticket }) =>
    ticket.blocks.flat().map((numbers, i) => ({ table_no: table.table_no, ticket: ticket.ticket, row_no: i + 1, numbers }))) ?? null;
