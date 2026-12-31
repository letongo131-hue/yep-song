# YEP "Sóng": masked singer guessing game, and Lô tô

Two live games for 500 guests at 52 tables plus 2 backups, run once, on one night. Reliability beats features.
Read `docs/SYSTEM_DESIGN.md` before any work. It is the source of truth.

## Rules
- All game rules (clock, lock, score, streak, phase changes) live in `supabase/migrations/` (`0001_game.sql` for the song game, `0003_loto.sql` for Lô tô, `0004_no_prize_tables.sql` for tables without prizes). Never repeat them in the client. Change the database only with a new migration, and run `npm run test:game` and `npm run test:loto` after it.
- `src/loto/tickets.json` is fixed and already sent to the tables. Never change, sort or regenerate it (`npm run test:tickets`).
- Never commit which tables have `prize = false` (`data/no-prize.json`). They never hold a place and win Lô tô only when the host allows it. Nothing sent to phones or the big screen may mention this.
- The app never draws a Lô tô number. The host types what the MC calls, and the database finds the winner.
- `src/lib/vnSearch.ts` is finished and tested. Use it as it is.
- Clients call only the `public` functions. Never expose the `game` schema and never use a secret key in this repo.
- Never commit employee names, singers, hints or QR tokens. `data/` is ignored on purpose.
- Realtime messages are empty "pokes". On a poke, refetch the state. The app must stay fully playable with Realtime off.
- Supabase is on the **Free plan**. Follow section 3 of the design document: open a Realtime socket only when the server returns a `channel`.
- The LED wall is 2:1. Layouts must fill 16:9 to 2:1 without stretching.
- The audience screen (`screen.html`) is display only: no buttons, links or host code. The host console is a separate page (`host.html`).
- Employee names on phones live in memory only and are wiped when the game ends. Never store or log them. See "Employee data" in section 5.
- Render from server state only. A reload at any moment must restore the right screen.
- UI text is Vietnamese with full accents. Code and comments are English.
- Animate `transform` and `opacity` only. Water runs in one WebGL canvas.
- The big screen never shows what a table answered, only that it answered.

## Stack
Vite, React, TypeScript (strict), @supabase/supabase-js, motion, ogl, qrcode. Hash routing, hosted on GitHub Pages. Ask before adding another dependency.

## Commands
`npm run dev`, `npm run build`, `npm run test:search`, `npm run test:race`, `npm run test:tickets`, `npm run test:loto` and `npm run test:game` (both need a local Postgres database named `song_test`), `npm run dev:server` (local stand-in for Supabase with fake data), `npm run test:e2e-load`, `npm run check:realtime`

## Design
Use the Impeccable skill for UI work and Emil Kowalski's skills for motion. If they conflict with section 7 of the design document, the document wins.
