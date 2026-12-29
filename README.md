# YEP "Sóng" starter kit

The database, name search, captain page, audience screen and host console are built. Section 6 says what still has to be checked on real devices.

## 1. Set up Supabase (Free plan)
Already ran an earlier version? Run `supabase/remove_old_version.sql` first. It deletes the game's data, then you add the hosts again.

1. Create a project in the Singapore region.
2. In the SQL editor, run `supabase/migrations/0001_game.sql`, then `supabase/migrations/0002_host_screens.sql`.
3. In Authentication, turn off public sign-ups and add a user for each host.
4. For each host, run: `insert into game.hosts select id from auth.users where email = 'you@company.com';`
5. Keep the `game` schema out of the exposed schemas in the API settings.
6. In Realtime settings, turn off **Allow public access**, and set **Max concurrent clients** to 100 if you can edit it.
7. Put the project URL and publishable key in `.env.production`. The website is built with them. Both are visible in the web page anyway, so they are safe in the repo. Never put a secret key there.

## 2. Set up GitHub
The repo starts **private**, and the website stays off until its owner makes it public. On the free GitHub plan, Pages only works for public repos. A public repo is safe here because names, singers and QR tokens are only in Supabase.

1. In Settings > General, at the bottom, choose **Change visibility** and make the repo public.
2. In Settings > Pages, choose **GitHub Actions** as the source.
3. In Actions > Deploy, choose **Run workflow**. Later changes go live by themselves on every push to `main`.

`keepalive.yml` stops the Free project from pausing. In Actions, run it once by hand to check that it works.

## 3. Add the design skills
From this folder:
```
npx impeccable install
npx skills@latest add emilkowalski/skills
```
Restart Claude Code, then run `/impeccable init` and point it at `docs/SYSTEM_DESIGN.md`.

## 4. Build with Claude Code
Send one prompt at a time, and check the "Done when" column before the next.

1. `Read CLAUDE.md and docs/SYSTEM_DESIGN.md. Plan milestone 0, then build it. Keep the existing package.json scripts and tests. Stop when the page is live and report the Realtime check.`
2. `Build milestone 1. Show me that it recovers from a 10-second network cut and works with Realtime off.`
3. `Build milestone 2 with plain styling. Then walk me through a full practice game.`
4. `Build milestone 3, including the waiting page and login. Use /impeccable shape first, then build, then use the mobile-native skill to check it.`
5. `Build milestone 4. Start with the attendance board and the LED test page. Then prototype the water shader alone first and show me rounds 1, 3 and 5 before connecting it.`
6. `Build milestone 5. Use the choreograph skill for the Wave Race and add a demo mode with fake scores so I can replay it.`
7. `Build milestone 6. Run the load test, then /impeccable audit, /impeccable harden and /impeccable polish. Fix what they find without changing the game rules.`

## Three links
- Players: the QR cards
- Audience screen: copy the link from the host console, then open it with `tools/open-screen.bat` (Windows) or `tools/open-screen.command` (Mac)
- Host: `https://YOUR-SITE/host.html`

## Try the demo
Sign in to the host page, open **Chuẩn bị** and press **Nạp dữ liệu demo**. It only appears while there is no employee list. A few phones are enough, because the computer answers for the empty tables. Press **Xoá dữ liệu demo** before importing the real list.

## Stress test the live site
In Settings > Secrets and variables > Actions > **Secrets**, add `LOAD_EMAIL` and `LOAD_PASSWORD` (a host login). Then run **Stress test the live site** in Actions. It takes about 4 minutes. Never run it during the show.

## Tests
```
npm install
npm run test:search
npm run test:race
createdb song_test && npm run test:game && npm run test:load
npm run dev:server      # leave it running, then in a second window:
npm run test:stress
```

## 5. Practise on one laptop
Needs Node 22 and a local Postgres. Uses made-up names and never touches Supabase.
```
npm install
createdb song_test
npm run dev:server     # wipes song_test, prints the host, audience and table links. Host password: song
npm run dev            # in a second terminal
npm run test:e2e-load  # 50 simulated captains play five rounds, 50 answers within a second
```
Set `TEST_DATABASE_URL` if your Postgres needs a password. `REALTIME=off npm run dev:server` runs on polling alone.

To replay a scene on the audience page with fake scores, open `screen.html#/demo/NAME`:
`attendance`, `guess1` to `guess5`, `reveal1` to `reveal5`, `race1` to `race4`, `finale`, `perform1` to `perform5`.

## 6. Still to check on the real thing
- `npm run check:realtime -- "AUDIENCE LINK"` after Supabase is set up. If an unsigned phone is refused, the game runs on polling. Phones then open the search box up to 2 seconds later, inside the 3-second countdown.
- The captain page on iPhone Safari, Android Chrome and Zalo's built-in browser.
- The audience screen at 60 fps on the event laptop, and `screen.html#/KEY/test` on the LED wall.
- `test:e2e-load` against a second Free Supabase project (settings are at the top of `tests/load.ts`).
