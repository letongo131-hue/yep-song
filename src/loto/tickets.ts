// The 54 fixed tickets, made once by tools/make-tickets.mjs. Changing one number breaks the guarantee of a single first winner (tools/check-tickets.mjs).
import data from "./tickets.json";

export const TICKETS_NEEDED = 54;
/** Numbers run from 1 to this. */
export const MAX: number = data.max;
export type Ticket = { ticket: number; blocks: number[][][] };
export const TICKETS: Ticket[] = data.tickets;

export type Holder = { table_no: number; name: string };
/** Who holds which ticket: tables in order get tickets 1, 2, 3 ... Null unless there are exactly 54. A backup table keeps its ticket while switched off.
 *  The printed files and the database are both filled from this one function. */
export function assignTickets<T extends Holder>(tables: T[]): { table: T; ticket: Ticket }[] | null {
  const playing = [...tables].sort((a, b) => a.table_no - b.table_no);
  return playing.length === TICKETS_NEEDED ? playing.map((table, i) => ({ table, ticket: TICKETS[i] })) : null;
}
/** Rows as the database takes them: 9 for each table. */
export const ticketRows = (tables: Holder[]) =>
  assignTickets(tables)?.flatMap(({ table, ticket }) =>
    ticket.blocks.flat().map((numbers, i) => ({ table_no: table.table_no, ticket: ticket.ticket, row_no: i + 1, numbers }))) ?? null;
