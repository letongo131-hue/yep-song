# System design: YEP "Sóng" masked singer game

## 1. The game

| Item | Decision |
|---|---|
| Players | 52 tables of 10. One captain's phone per table |
| QR codes | One per table, different for each, used all night. The code tells the app which table is answering |
| Login | Closed until the host opens it, about 10 minutes before the show. Before that, a scan shows a waiting page |
| Rounds | 5, one masked singer each |
| Guessing time | 90 seconds, opened by the host after the performance, following a 3-second countdown |
| Answer | One final answer per table, picked from the employee list. No changes after confirming |
| Hints | 2 per singer, shown by the host. Suggested at 30 and 60 seconds |
| Winner | Highest total after round 5. The whole table gets the prize |

**Look:** guessing happens *Beneath the Surface* (silhouette under water). Scores are a *Wave Race* (paper boats).

### Scoring

| Part | Points |
|---|---|
| Correct with 0 / 1 / 2 hints shown | 500 / 400 / 300 |
| Speed | 700 at the start, falling evenly to 0 at 90 s |
| Streak of 2 / 3 / 4 or 5 correct | +100 / +200 / +300 |
| Wrong or no answer | 0, streak resets |

- A hint counts only after it has been up for 1 second, so nobody loses points mid-tap.
- An answer arriving up to 1 second after time is accepted with 0 speed points, to allow for the network.
- Ties are split by number correct, then by total answer time on correct answers. Table number is the last resort, so if two tables are level on all three, the host settles it with a tie-break on stage.
- Round 1 wrong, then four correct at 18 s with no hints: **4,840**. Five correct at 45 s with one hint: **4,650**.

To rebalance, edit only `base_points`, `speed_points` and `streak_bonus` in the migration.

## 2. Architecture

```
Captain phones (50) ──┐   HTTPS function calls    ┌────────────────────────────┐
Big screen (1 + spare)├──────────────────────────►│ Supabase (Singapore region)│
Host console (1 + 1)  ┘◄── "poke" by Realtime ────│ Postgres: rules and scores │
        ▲                                         │ Auth: host login only      │
        └── static files from GitHub Pages        └────────────────────────────┘
```

There is no app server. Three things keep it quick:

1. **Few connections.** At most 55 live ones, enforced by the database (section 3).
2. **Search runs on the phone.** The list of about 500 names downloads once when the captain joins, stays in memory only, and is wiped when the game ends (section 5).
3. **Pokes, then polling.** Realtime only says "something changed", and the device refetches. If Realtime fails, polling carries the game with a delay of a few seconds.

| Client | Realtime | Polling |
|---|---|---|
| Waiting page | never | every 10 s, spread randomly, only while visible |
| Captain, logged in | yes | every 2 s while performing, otherwise every 4 s while Realtime is connected. Without it, every 1 s while guessing and 5 s in other phases |
| Big screen | first 3 only | every 1 s |
| Host console | never | every 1 s, and straight after its own actions |
| "Table taken" page | never | never |

Phones wait a random 0-150 ms before refetching on a poke. Every client also refetches when the page becomes visible or comes back online. Table names reach the big screen by its 1-second polling, so an answer appears within about a second and costs no Realtime messages.

**Clock:** every state reply has `server_now`. The client keeps the offset from its fastest reply and counts down to `ends_at`. The countdown is only for show. The database decides what was on time.

## 3. Staying inside the Supabase Free plan

| Free plan limit | Most this game uses | What enforces it |
|---|---|---|
| 200 Realtime connections | 55: 52 captains and 3 screens | One phone per table. A fourth screen gets no `channel` and only polls |
| 100 Realtime messages per second | 56: one poke to 55 listeners | Only host actions send a poke, at most once a second (`TOO_FAST`) |
| 5 GB of data out per month | under 1 GB for a full evening | Small replies, employee list fetched once per phone |
| Pauses after a week of low activity | - | `keepalive.yml` queries the database four times a day |

**Client rules**
- Open a socket only when a reply contains a non-null `channel`, and join only that topic. Never open one on the waiting, taken or host page.
- Allow one socket per phone. Use `navigator.locks` so a second tab polls instead.
- When a state call returns `NOT_CAPTAIN` or `BAD_KEY`, close the socket at once.
- If a socket is refused or drops, keep playing by polling and retry after 5, 10, then 30 seconds. Never retry in a tight loop.

**Dashboard:** in Realtime settings, turn off "Allow public access". Set "Max concurrent clients" to 100 if the Free plan lets you edit it. These counts cover the app itself. Someone technical could still open extra connections with the public key, and this cap is what contains that. The game itself never needs Realtime, because polling can carry all of it.

## 4. Game flow

```
waiting ─open_login─► lobby ─start_performance─► performing ─open_guessing─► guessing ─lock─► locked ─reveal─► revealed
   ▲                    │                            ▲                          │ show_hint ×2                    │
   └────close_login─────┘                            │                          └─restart_round─► performing      │
                                                     └────start_performance──── leaderboard ◄──leaderboard (R1-4)─┤
                                                                       finished ◄─finish─ finale ◄──finale (R5)───┘
```

- `waiting`: scans show the waiting page. No table can be claimed and no employee name is sent.
- `lobby`: login and attendance (điểm danh).
- `start_performance` from the lobby is refused with `TABLES_MISSING` and the list of missing tables until all are in. `start_anyway` skips the check. A late table can still log in during the game.
- `close_login` stops new logins. Captains already in stay in.
- `lock` works once time is up plus 1 second, or as soon as all tables have answered. The host console calls it automatically. If the console is offline, late answers are still refused.
- `undo_reveal` returns to `locked` from the reveal, leaderboard or finale, so a wrongly set singer can be fixed and scored again.
- `finish` deletes all names for good (section 5). The console asks for confirmation first. After a rehearsal, stop at `finale` and use `host_reset` instead, or the list has to be imported again.
- `restart_round` is for technical failures and clears that round's answers.
- Every action sends the `version` it saw. Double clicks and a second console are ignored safely (`STALE`).

## 5. Database

Tables in the private `game` schema: `hosts`, `displays`, `employees`, `tables`, `rounds`, `state` (one row), `answers`, `scores`. Full definitions are in the migration.

### Functions

| Function | Caller | Purpose |
|---|---|---|
| `get_login_status(p_token)` | any scan | Table name, whether login is open, whether the table is taken |
| `join_table(p_token, p_device)` | captain | First phone claims the table. Errors: `LOGIN_CLOSED`, `TAKEN`, `OTHER_TABLE`, `NO_DEVICE`, `BAD_QR` |
| `get_directory(p_token, p_device)` | captain | Employee list, only for a logged-in captain |
| `submit_answer(p_token, p_device, p_employee)` | captain | Errors: `CLOSED`, `NOT_OPEN`, `NOT_CAPTAIN`, `NOT_COMPETING`, `UNKNOWN_EMPLOYEE`. Retrying is safe: it returns the first answer |
| `get_captain_state(p_token, p_device)` | captain | Phase, clock, shown hints, own answer, own result, Realtime `channel`. Also marks the phone as online |
| `get_screen_state(p_key, p_device)` | big screen | Needs the screen key from the host console. Attendance, phase, clock, shown hints, submitted tables, and results after reveal |
| `host_action(p_action, p_version)` | host | Moves the game along |
| `host_get_state()` | host | Everything, including secrets and number correct so far |
| `host_get_directory()` | host | Employee list for setup and paper answers |
| `host_submit_for(p_table, p_employee)` | host | Paper answer when a phone fails |
| `host_release_table(p_table)` | host | Lets a new phone take over |
| `host_import_employees(p_rows)`, `host_save_tables(p_rows)` | host | Setup, lobby only |
| `host_save_round(...)` | host | Singer, mascot, hints |
| `host_purge_people('DELETE')` | host | Deletes all names at once, outside a running game |
| `housekeeping()` | keep-awake job | Deletes names 12 hours after an unfinished finale |
| `host_reset('RESET')` | host | Clears a rehearsal, keeps the setup and QR codes |

### Security
- Singer and unshown hints are never sent to phones or the screen before their moment.
- The QR token is in the URL after `#`, so it does not reach GitHub's server logs.
- Hosts sign in with Supabase email and password. Turn off public sign-ups. Only users listed in `game.hosts` have host rights.
- Clients may listen to Realtime but have no permission to send. The topic name is random and given only to admitted devices.
- In milestone 0, confirm that a phone that is not signed in can join the private topic. Supabase's documentation shows this only for signed-in users. If it is refused, use polling only. Do not switch to a public topic.

### Employee data
No employee codes. The CSV has two columns: `name,dept`. The database gives each person a random ID used only in this game.

| Where | What it holds | When it goes |
|---|---|---|
| Captain phones | Names. Department only for people who share a name | Wiped at `finale` or `finished`, on `NOT_CAPTAIN`, 4 hours after download, or when the page closes |
| Supabase | Names, departments, singers, hints, answers | Deleted when the host presses finish, or by `housekeeping` 12 hours later |
| Supabase after the game | Table numbers and scores only | Kept for the results |
| Host's CSV file, singer photos | Originals | Deleted by hand. Photos: Supabase Storage |

**Client rules**
- Keep the list and search index in a variable. Never write them to `localStorage`, `sessionStorage`, IndexedDB, a service worker cache, the URL or the console.
- To wipe, clear the list, the index, the search box and the results. Show "Đã xoá danh sách tên khỏi máy này".
- Browser storage may hold only the QR token and device ID, and both are removed at `finished`.
- After a reload the phone downloads the list again, only while the server still allows it.

Wiping cannot undo a screenshot or a copy that someone took on purpose during the game.

### Threats checked

| Threat | Protection | What remains |
|---|---|---|
| Someone scans another table's card first | Captain confirms a large table number, attendance board shows who is in, host can release | Staff should hand out or watch the cards |
| One phone claims several tables | Refused (`OTHER_TABLE`) | None |
| Two phones scan together | Exactly one wins (tested with 20 at once) | None |
| Made-up QR codes | Random 122-bit codes | Not guessable |
| Reading the singer or hints from the phone's network traffic | Never sent before their moment | The host laptop does hold them |
| Sending late, twice, or changing an answer | Refused by the database | None |
| Copying another table's answer | The screen shows only table names | People can still talk |
| Harvesting employee names | List needs a logged-in captain | 50 captains do receive names during the game. Import no other personal data |
| Fake live messages | No send permission, secret topic, no data in messages | None |
| Screen link seen by guests | The key is removed from the address bar after loading | Keep the link off group chats |
| Flooding the API | Rejected calls are cheap: 300 fake scans a second did not slow the local test | A determined attack could still slow a Free project. Fallback is paper |
| Host password guessed | Long unique password, public sign-ups off, two-step login on the Supabase account | None |

**Do not add a limit per IP address.** Guests on the venue Wi-Fi share one address, so it would lock out real captains.

Before the event, run **Security Advisor** in the Supabase dashboard. It may warn that `SECURITY DEFINER` functions can be called by `anon`. That is intended for these eight only: `get_login_status`, `join_table`, `get_directory`, `submit_answer`, `get_captain_state`, `get_screen_state`, `may_listen`, `housekeeping`.

## 6. Screens

Three separate pages, each with its own HTML file and code bundle (Vite multi-page build):

| Page | Address | Who sees it | Controls |
|---|---|---|---|
| Player | `/#/join/:token` | Captains | Login, search, confirm |
| Audience screen | `/screen.html#/:key`, test page `/screen.html#/:key/test` | Everyone, on the LED wall | **None** |
| Host console | `/host.html`, QR cards `/host.html#/qr` | Host only, after sign-in | All |

- The audience page never imports host code, never links to the host page, and never signs in. Create its Supabase client with `persistSession: false`, so it stays powerless even on a laptop where the host is signed in.
- The screen key only allows reading. Every host function also checks the host's sign-in in the database.
- Best setup is two laptops. With one, use an extended display, never mirrored.

### Captain phone
Make a device ID with `crypto.randomUUID()`, and keep it with the token in `localStorage`.

| State | Shows |
|---|---|
| Waiting | Calm water, table number, "Chưa mở đăng nhập. Chờ hiệu lệnh từ MC nhé!" When login opens, the login button appears by itself |
| Login open | "Bàn 12" in large type, "Tôi là đại diện bàn, đăng nhập". Never log in by itself, because several people may scan |
| Lobby | "Điểm danh thành công! Bạn là đại diện Bàn 12", with a connected light |
| Performing | "Lắng nghe và quan sát!" The search is locked |
| Guessing | Countdown, shown hints, search box, up to 8 results |
| Confirm | Name in large type with accents, department if shown, "Chốt đáp án" and "Chọn lại" |
| Sent | "Đã chốt!" with the name and answer time. Show this only after the server accepts |
| Sending trouble | "Đang gửi lại…" Retry every second until 1 s after time. The server records when a try arrives, not when the captain tapped |
| Closed, no answer | "Hết giờ! Chờ vòng sau nhé" |
| Revealed | Wait 5 s so the stage comes first, then the total points for the round, as one number |
| Leaderboard | Wait 12 s, then own rank and total |
| Finale | "Nhìn lên màn hình!" No rank until `finished` |
| `OTHER_TABLE` | "Máy này đã đăng nhập cho bàn khác." |
| `TAKEN` | "Bàn này đã có đại diện. Cần đổi máy? Báo ban tổ chức." |

**Search rules**
- `nguyen tran thien` and `nguyễn tran thiên` both suggest Nguyễn Trần Thiện *and* Nguyễn Trần Thiên. Typed accents only decide which comes first.
- Results show the department whenever two people share a name.
- When there are more than 8 matches: "Còn 12 người nữa, gõ thêm tên nhé".
- Input: `autocomplete="off" autocorrect="off" spellcheck="false"`, 16 px or larger so iPhones do not zoom. Update on `input` events, because Vietnamese keyboards compose letters as you type.
- Grey out past singers (`past_singers`).

### Audience screen
**Display only.** No buttons, menus, links, inputs, error pop-ups or mouse pointer. Everything on it follows the host console. If the connection drops, keep the last picture and show only a small dim dot in a corner. The host console shows the actual warning.

**Full screen and sound:** browsers block sound until someone interacts, and a button is not allowed here. Open it with `tools/open-screen.bat` or `tools/open-screen.command`, which start Chrome in kiosk mode with sound allowed. As a fallback, any key press starts full screen and sound without showing anything. On load, move the key from the address bar to `localStorage`.

**Size:** the LED wall is 6 m × 3 m, which is 2:1, not 16:9. A 16:9 picture on it is either stretched 12.5% wider or gets a 33 cm black bar on each side. Build one layout that fills any shape from 16:9 to 2:1: keep text, clock and boats inside a centred 16:9 area, and let the water run to the edges. Never hard-code 1920×1080.

**Test page** (`/test`): a circle, corner marks, the page size in pixels, and sample text. If the circle looks oval, the LED operator must fix the scaling. Set the laptop to the wall's real pixel size if the processor accepts it.

**Text size:** at 3 m tall, smallest text is 1/22 of the screen height (about 14 cm). LED walls are coarse, so avoid thin strokes and fine detail. Keep a 5% safe margin.

| State | Shows |
|---|---|
| Waiting | Title and calm water, "Chuẩn bị điểm danh" |
| Lobby | Attendance board, below |
| Performing | Calm water, round number, mascot name |
| Guessing | Silhouette under water, countdown, hints, submitted count, table name pop-ups |
| Locked | Water goes still, "Đã khoá đáp án" |
| Revealed | Water parts, singer's name, number of correct tables |
| Leaderboard | Wave Race, below |
| Finale / finished | Places 5 to 1, then the winning table |

**Attendance board (điểm danh):** 50 lanterns in a 10 × 5 grid, each with a large table number, plus "43/50 bàn đã điểm danh". A lantern is dark until its table logs in, then lights with a ripple. If a phone goes quiet for 25 s, the lantern dims and shows "mất kết nối". When 10 or fewer are missing, list them in large type for the MC to call: "Còn thiếu: Bàn 7, 19, 32". When all are in, light the whole grid and show "Đủ 50 bàn!".

**Pop-ups:** compare the new `submitted` list with the last one. Each new table drops a ripple with its name for 1.8 s. Show at most 6 at once and queue the rest 120 ms apart, faster when the queue is long. On reload, treat existing entries as already shown.

### Host console (separate page, never projected)
- A small live preview shows what the audience sees.
- After `finale`: **Kết thúc và xoá danh sách nhân viên**, with confirmation. Then show "Đã xoá" and remind the host to delete the CSV file and photos.
- Before the show: **Mở đăng nhập**, then the attendance grid with missing and disconnected tables first. **Bắt đầu** stays locked while tables are missing. **Vẫn bắt đầu** asks for confirmation and lists them.
- One large button for the next step. Other actions sit behind a menu, and restart and reset ask for confirmation.
- Shows the clock, answers in, correct so far, tables still missing, and the current hints.
- The hint button glows at 30 and 60 seconds. The host decides, and can skip it when most tables have answered.
- Table grid with logged-in, online and answered lights. Tapping a table offers release or paper answer.
- After every round, save the standings to `localStorage` and offer a CSV download. The Free plan has no backups, and this lets you finish on paper if the internet fails.
- Shows the big screen link with a copy button.
- **Demo:** while there is no employee list, Setup offers 300 made-up people, five sample rounds and 50 tables in one click. The console then shows each answer, and the computer answers for tables where nobody has logged in. Demo people carry "(demo)" in their department. None of this is available with a real list.
- Setup: CSV import (UTF-8, columns `name,dept`, with a preview). `DUPLICATE_PERSON` lists people with the same name and department, so the team can write something like "Kế toán HN" and "Kế toán HCM", 50 tables, 5 rounds, checklist.
- `/host.html#/qr`: downloads for printing, one code per table: a PDF of A4 sheets with 20 codes of exactly 4 × 4 cm, each with its table name, and a ZIP with one 4 × 4 cm SVG per table. It can also print 50 A6 cards, four per A4, with a large table number and "Chờ hiệu lệnh MC rồi quét". Print only from the final web address, because the address is inside the code.

## 7. Visual direction

**Mood:** bright, sunny and positive. The water is always clear and sunlit, never dark or deep. White letters carry a navy outline so they stay readable on it.

**Idea:** water changes form and still keeps moving. Each round uses the same water shader with different settings, so there is one scene to perfect.

| Round | Form | Mood colours |
|---|---|---|
| 1 | Mưa (rain) | clear sky blue, white |
| 2 | Sông (river) | bright jade, sun gold |
| 3 | Băng (ice) | light cyan, white |
| 4 | Sương (mist) | lilac, rose |
| 5 | Biển (ocean) | sunny azure, warm gold |

**Host console tokens** (the audience screen and phones use the brighter colours in their own style sheets)**:** abyss `#04141F`, deep `#0A2E42`, current `#13708A`, foam `#E9FBF8`, lantern `#FF9F45` (actions and points only), coral `#FF5D5D` (last 10 seconds only).

**Type:** Phudu for display and Be Vietnam Pro for text. Both have Vietnamese accents. Host the files in the app with Fontsource. Use fixed-width digits for scores and the clock. Leave enough line height for stacked accents such as "Ễ".

**Captain phone:** follows the party invitation instead of the tokens above: a sunny sea blue, its silk ribbons at the edges, ribbon-silk numerals (Playfair Display), brush script for short cheers (Dancing Script) and warm gold for actions and points.

**Avoid:** purple-to-blue gradients, glass cards everywhere, emoji as icons, and stock wave dividers.

### Water shader
One full-screen `ogl` canvas with settings for `clarity`, `flow`, `colour`, `ripples[12]` and `part` (0-1, the water opening). Draw at 0.6 scale, and drop to 0.4 if frames average over 20 ms. If WebGL fails, show a CSS gradient. The silhouette is a neutral masked figure, or the mascot's outline if the team supplies one. `clarity` goes 0.15, then 0.35 and 0.55 with each hint.

### Leaderboard: Wave Race (about 13-18 s)

| Time | Motion |
|---|---|
| 0-4 s | The boats start in last round's order with `prev_total`. Each table's points for the round land as one number, and its total counts up. Base, speed and streak are never shown separately. Each boat's wave grows with its streak: ripple, wave, tsunami |
| 4 s on | A wave sweeps through and the overtaking starts. Boats pass one place at a time: the faster boat pulls clear in front, then takes the lane. A table new to the top 5 comes from behind in a sixth lane and passes fifth place. A table that falls out drops back into that lane and drifts away. One overtake takes about 2 s, and a complete reshuffle up to 7 s |
| Next 3 s | All five race to a chequered finish line, the leader first |
| Next 3 s | A five-step podium rises out of the water, from fifth place to first |
| Last 1 s | Settles, with the biggest climber named |

In round 1 nobody has a previous score, so the five new leaders ride in together. `src/screen/overtakes.ts` works out the overtakes. `screen.html#/demo/overtake` plays table 6 taking fifth place from table 5.

Boats have silk sails with the table number on them. The sail colour depends on the table number and is the same on the captain's phone. The pictures come from `tools/render_art.py`.

**Finale (about 40 s):** places 5, 4 and 3 climb the podium one at a time. The last two boats race side by side, one wave passes, and the winner crosses the line. Then the full podium shows the winner's boat in gold with "Cả bàn cùng thắng!" until the host finishes.

Use springs for boats and ease-out for text. Every sequence can be skipped by the host moving on. With reduced motion on, use fades on phones.

**Sound:** submission drop, last 10 seconds, lock, reveal, wave, winner. Files go in `public/sfx`. Use licensed or original audio.

## 8. Build plan

| # | Build | Done when |
|---|---|---|
| 0 | Vite app, Supabase link, deploy, Realtime check | The page is live on GitHub Pages. `test:game` and `test:search` pass. The unsigned private topic is confirmed, or polling only is chosen |
| 1 | Data layer: state hook with poke, polling, clock offset | Killing the network for 10 s recovers by itself. Works with Realtime off |
| 2 | Host console and setup | A full game can be run from the console with plain screens |
| 3 | Waiting page, login, captain phone | Works on iPhone Safari, Android Chrome and Zalo's built-in browser |
| 4 | Big screen: attendance, water, pop-ups, reveal | 60 fps on the event laptop. Fills 16:9 and 2:1 without stretching. 50 answers in 2 s all appear |
| 5 | Wave Race and finale | Correct for ties, tables entering or leaving the top 5, and fewer than 5 scoring tables |
| 6 | Load test and hardening | See below |

**Load test (`tests/load.ts`):** 50 simulated captains against a second Free Supabase project, five rounds, with all 50 submitting within 1 second. Run it once with Realtime and once with polling only. Pass: no lost answers, 95% of replies under 500 ms, pop-ups within 1.5 seconds, and no more than 53 connections in the Realtime report. `tests/load.local.ts` covers the database alone.

**Stress test (`tests/stress.ts`):** full games with 50 phones, a waiting crowd, 4 screens and 2 hosts, while things go wrong: phones racing for one table, every phone reloading mid-round, no Realtime, repeated answers, fake QR codes and answers in the last two seconds. It runs locally, or against the live site from Actions > **Stress test the live site**. It uses the demo people and stops without changing anything if it finds a real employee list or an open game.

## 9. Event night

**One week before:** load real data, print QR cards, show the test page on the LED wall, and rehearse with 5 or more real phones at the venue. Stop at the finale, then run `host_reset`. Test the finish button with made-up names.

**The day before:** open the Supabase dashboard and check that the project is active. A paused Free project has to be resumed by hand.

**Two hours before:** wired internet for the screen laptop, with a 4G/5G hotspot as backup. Turn off sleep and notifications on both laptops. Do not deploy after this point.

| Time | Who | Step |
|---|---|---|
| T-15 min | Host | Open the big screen and console. Check that a scan shows the waiting page |
| T-10 min | Host, MC | Press **Mở đăng nhập**. MC asks each table's representative to scan and log in, on mobile data if possible, because 500 guests can swamp the Wi-Fi |
| T-5 min | MC | Read out the missing tables from the board |
| T-2 min | Floor staff | Help the last tables, or give them paper |
| T-0 | Host | **Bắt đầu** at 50/50, or **Vẫn bắt đầu** |

| Problem | Action |
|---|---|
| Captain's phone dies | Host releases the table, another phone scans the QR |
| No time for that | Captain holds up a paper answer, host enters it |
| Screen laptop fails | Open the audience link on the spare. It restores itself |
| Host laptop fails | Sign in on the second console |
| Many tables drop out | `restart_round` and repeat the 90 seconds |
| Internet fully down | Paper slips, collected at 90 s: 500 per correct answer plus the streak bonus |

Only the host and setup team should know the singers' names.

**After the show:** press **Kết thúc và xoá danh sách nhân viên**, download the results, then delete the CSV file and singer photos.

## 10. The second game: Lô tô

Everything is in `supabase/migrations/0003_loto.sql` and `src/loto/`. `supabase/rollback_0003.sql` takes it out again without touching the song game.

**Rules.** 54 tables, one fixed ticket each (`src/loto/tickets.json`, 9 rows of 5 numbers from 1 to 50, made by `tools/make-tickets.mjs single 50 1`). The MC draws by hand and the host types each number. The number that fills a row makes that table the winner at once, whether or not anyone tapped. No number can be entered until the host chooses **Chơi tiếp** or **Kết thúc Lô tô**. A table wins at most once in a game, and tables filled by the same number win together. With all 49 prize tables playing, the first win is always a single table; with both backups off a tie happens in about 1.5% of games. In simulation the first win comes before 15 numbers in 22% of games, at 15 to 20 in 58%, later in 21%, and never after 26.

**Phases:** `ready`, `playing`, `won`, `closed`. Undo removes the last number and any win it caused, from any phase after `ready`. Continue works from `won` and `closed`. Reset clears numbers and winners, keeps logins and the song game, and raises `run`, which clears the marks on phones.

**Two games, one login.** `game.event.active_game` picks what every page shows. Switching is refused during `guessing` and `locked`, and changes nothing else, so either game can go first and the host can switch back. The old `get_captain_state` and `screen_state` are kept unchanged and wrapped, with `active_game`, `ended`, `loto` and `loto_next` added. Phones stay logged in after the song game and forget everything when the host ends the event (`ended`). Reopening the event frees every table, because the phones have forgotten their device ID.

**Tickets and tables.** Tables in order get tickets 1 to 54 (`assignTickets`), whether switched on or not. The PDFs and the database both use it. Tickets are loaded when the host switches to Lô tô and again on **Bắt đầu Lô tô**. Adding, removing or renumbering a table after the PDFs are sent changes who holds which ticket.

**Access.** No new function is open to `anon`. Phones and screens only read.

**Tables without prizes** (`0004_no_prize_tables.sql`, `game.tables.prize = false`). Which tables these are is private: it is only in the host's copy of the SQL and in `data/no-prize.json`, never in this repository. In the song game these tables answer and score, `standings` leaves them out, and their phones show points without a rank. In Lô tô a full row of theirs is told only to the host (`loto_private`), who can press **Cho thắng**; from then on it is a win like any other. Their tickets are outside the single-winner guarantee. `get_captain_state` and `get_screen_state` never say that a table has no prize.

**Backup tables** 53 and 54 start switched off (`competing = false`). The host switches a table on or off in its dialog at any time.

**Phone.** Marks live in `localStorage` and are the captain's own. The ticket never shows which numbers were called. A fully marked row whose number is not typed yet says "Chờ số 37 lên màn hình…".

**Rehearsal copy.** The branch `loto` is published at `/yep-song/thu/` next to the live site, on the same database. Its QR codes must not be printed.

**Checks:** `npm run test:tickets`, `npm run test:loto`. Demo scenes: `#/demo/loto`, `loto-kinh`, `loto-donggiai`, `loto-xong`.
