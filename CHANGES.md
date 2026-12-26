# Player pages and automation (December 2026)

## Do these before deploying
1. **Supabase SQL editor:** run `supabase/migrations/0010_player_page_and_automation.sql` once, then deploy. The version that is live now keeps working after it. (Deployed the code first by mistake? The app stays up; the new parts start working once the file has run.)
2. `npm install` (one new package, `web-push`).
3. *(Optional)* **Reminders:** see "Reminders" in the README. Without the keys nothing about them is shown.

## New for players
- **One page for the whole season** (`/me#k=<code>`): all matches and trainings, own matches, goals, assists and training attendance, latest results. Works for a player in several clubs. The links are under Squad → Player pages.
- **I'm away:** everything between two dates is answered "no", also matches and trainings added later. An answer the player or the coach gives always wins; removing the dates takes back only the automatic answers.
- **Calendar** that updates itself, and **reminders** (optional).

## New for coaches and staff
- **To do** on the home page: answers missing, no lineup, result not entered, attendance missing.
- **Trainings every week** on chosen days; change or delete one, or that one and all later ones.
- **Add several players** by pasting a list. Names already in the squad are left out.
- **Attendance** in one tap, **dates away** per player, and **earlier matches** against the same opponent.

## New for owners
- **Leave a club**, **delete my account**. The only owner is told to name another one first.
- **Country code** for WhatsApp: numbers starting with 0 used to open an error page there. They now get the code, or no button until one is set.
- A declined challenge is open to other clubs again (it used to be stuck), and the declined club sees "Declined".

## German, Italian and Turkish are complete
- About 490 texts per language were still English (the whole coach area, matchday, reports, social posts, landing page). All 779 are translated now, and a test fails if one is forgotten.
- Turkish speaks to everybody in the polite form; Italian says "società" for a club everywhere.
- **Landing page:** the dots of Ü and İ are no longer cut off, long headlines and the language box fit on small phones, and it says six languages (it still said three).

## Fixed on the way (both were in the live version)
- **Signing up could end on "this account has no club yet"** although the club had just been created. On connections with 40 to 200 ms per request it hit 5 of 12 sign-ups; now 0 of 12.
- **Switching clubs while a match page was open** switched straight back, so the next match went into the wrong club.

## Tested with
30 people in a real browser on a real Postgres: 10 owners, 10 coaches and staff, 10 players, in six languages, on phones from 320 px, tablets and desktops, each in a different situation (133 steps). Among them: a coach removed while he has the app open, a club deleted while someone is in it, answers closed a moment before the tap, no connection, a leaked link, a player in two clubs.

# Design refresh (December 2026)

No database change and no new environment variables. (`npm install` is needed: the fonts changed.)

## One look
- The app now uses the landing page's design: pitch green, chalk, card yellow and the Oswald headlines. It was plain black and white, so the public pages and the app looked like two products.
- All colours are in `tailwind.config.ts`, all shared styles in `src/app/globals.css`. One yellow button per screen marks the main action.
- New text font **Onest**. The old fonts had no Cyrillic letters, so Macedonian fell back to the phone's own font. `fonts.test.ts` checks every letter of all six languages.

## Screens
- **Home:** the next match (or the live score) with the whole squad as shirt numbers, coloured by answer. On a desktop, training, form and upcoming matches sit beside it.
- **Match:** Edit, Cancel and Delete moved into one "…" menu; answers have their own colours (green, orange, red).
- **Matches / Training:** one list with calendar dates; upcoming and past side by side on wide screens.
- **Lineup on a phone:** pitch and players are visible together; the players are two rows you swipe sideways.
- **Stats:** goals and assists come first and the names stay in place while scrolling (on a phone the goals were cut off).
- **Opponents, Settings, Sign in, player link, team search, team page:** redesigned. Search filters are folded on phones.
- The lineup image and the printed report use the same style.

## Phones, tablets, desktops
- Five tabs at the bottom of a phone (six did not fit), a narrow menu on tablets, a sidebar on desktops.
- Checked on 595 page views (every page, six languages, 320 to 1920 px wide): nothing overflows or is cut off. The same check found 93 places before.

## Details
- Questions such as "Delete this match?" are part of the app instead of the browser's grey box; Cancel is preselected for anything that deletes.
- Messages such as "Link copied" float, so the page no longer jumps. Failures in the social post dialog are no longer shown in green.
- Accessibility: readable contrast everywhere, labels on all fields, focus returns to where it was when a dialog closes, larger touch targets.

# Third audit: performance, security, sensitive data (December 2026)

## Do these before deploying
1. **Supabase SQL editor:** run `supabase/migrations/0009_performance_and_privacy.sql` **first**, then deploy. The new code calls functions this file adds; the code that is live now keeps working with it.
2. *(Recommended)* **Host:** put the server functions in the same region as the Supabase project.
3. *(Recommended)* **Supabase → JWT signing keys:** use an asymmetric key. The API then checks sign-ins itself instead of asking the Auth server each time. Works without it.

## Bottlenecks (measured on 500 clubs, about 2.9 million rows)
- The access rules ran a function for every row. Any signed-in account could keep the database busy for seconds with one unfiltered request (training answers 3,772 ms, match answers 1,910 ms); now under 1 ms. Backup pages 85 / 54 / 31 ms, now 2.6 / 1.8 / 1.3 ms. App start 8.3 ms, now 0.3 ms.
- Team, match and challenge search built the full answer for every hit before picking the page: matches 5.6 to 1.3 ms, challenges 9.7 to 1.4 ms. Search and its rate limit are one database round trip instead of two.
- Less JavaScript (compressed): landing 285 to 198 KB, player link 218 to 195 KB, sign-in 280 to 257 KB, teams 290 to 267 KB, dashboard 297 to 274 KB. Only the chosen language is loaded; the landing page and player links no longer load the Supabase client.
- Availability is polled only while answers can still come in. The sitemap and the keep-alive check are cached.

## Security
- A club could cancel a match the **other** club had already played (a 3:0 final became "cancelled"). Refused now once either match is live or finished.
- A coach could set player codes and share links to guessable values such as `a`. They are now created by the database only.
- Limits on rows per club and on list sizes: one request could store 20,000 players or a 5 MB "positions" field.
- `%` and `_` in the search boxes matched every club; they are ordinary characters now.
- Visitors with IPv6 could dodge the rate limit by changing address; they are counted per network.
- Content Security Policy on every page.
- No SQL injection found. `audit3.test.ts` keeps it that way: hostile strings through every text parameter, no dynamic SQL built from input, fixed `search_path`.

## Sensitive data
- Player links of finished matches and trainings still listed the whole squad, for ever. They close one day after kick-off and return no names.
- Personal and invite codes moved behind the `#`, out of server and proxy logs. Old links still work.
- New: *Replace this link*, *New personal link*, *New personal links for everyone*, *Erase personal data* (archived players).
- Server errors are logged without tokens, ids or email addresses.

## Bugs
- Cancelling a challenge after an earlier request was withdrawn left both matches in the calendar and notified the wrong club.
- A database outage showed team pages as "not found" (which search engines act on) instead of an error.
- Sign-in did nothing, without a message, if a password manager sent the form within 1.2 seconds.
- The landing page headline was English in Deutsch, Italiano and Türkçe.

# Second audit (December 2026)

## Do these before deploying
1. **Supabase SQL editor:** run `supabase/migrations/0008_audit_round_two.sql`.
2. **Supabase → Authentication → URL Configuration:** set the Site URL and add `https://<your-app>/login` to Redirect URLs (needed for "Forgot password?").
3. Set `NEXT_PUBLIC_SITE_URL` on your host.

## Security and privacy
- Invite codes: wrong guesses now count against the attempt limit (they were rolled back with the error, so the limit never applied); new codes are 20 characters.
- Player links and the signed-in app are `noindex`; `robots.txt` added.
- The public search API is rate-limited per visitor and only accepts whole-number paging values.
- A challenge can be confirmed once only (it could be repeated to flood the other club with notifications).
- Starting a new season is owner-only in the database too; a cancelled match cannot be given a result.
- TRUNCATE / REFERENCES / TRIGGER revoked from the API roles. The SQL tests now run with Supabase's default grants, and assert the exact list of functions a signed-in user may call.

## New
- **Forgot password / change password** (there was no way back into an account).
- **Download backup** (Settings → Your data) and **Delete club** (founder only). A club with match history could not be deleted at all before, not even from the Supabase dashboard.

## Bugs
- Report: substitutions were shown the wrong way round on screen; bench "came on" was matched by name instead of by player.
- A match created from an accepted challenge could not be deleted.
- Challenges never expired (nothing ran the expiry) and could be accepted after their date.
- Copying a lineup from a match of another format made Save fail; only same-format lineups are offered now.
- The backup export stopped at 1000 rows per table (and had no button).
- Errors were shown in the green "saved" style in Settings, Availability, Lineup, Report and Challenges.
- Lists stayed stale for a few seconds after deleting or finishing a match.
- Opening a match of another of your teams showed it with the wrong squad; the app now switches team.
- Full time builds the stats from the freshest timeline (a second coach's last entries were missed).
- Public team page: kick-off times were printed in the server's time zone.

## Performance
- Team search: typing in a filter reloaded all three lists on every keystroke; filters are debounced and each list reloads on its own.
- Public team page makes one database round trip instead of two; opening a lineup makes one instead of two.
- The challenge inbox returns the newest 100 requests / 50 notifications instead of everything; two new indexes.

## Repo
- `.idea/` and `tsconfig.tsbuildinfo` are removed from git (they are already in `.gitignore`).

# Security, performance and UX review (December 2026)

## Do these before deploying
1. **Supabase SQL editor:** run `supabase/migrations/0006_hardening_indexes.sql`, then `0007_answers_founder_invites.sql`.
2. **Supabase → Authentication → Providers → Email:** set the minimum password length to **8**.
3. *(Recommended)* **CAPTCHA:** create a free Cloudflare Turnstile widget, enable CAPTCHA (Turnstile + secret key) in
   Supabase → Authentication → Attack Protection, and set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` on your host. Both or neither.
4. `npm install` (Next.js 16.5.3 fixes a critical advisory; fonts are now npm packages).

## Security
- Next.js 16.3.8 → 16.5.3 (remote-code-execution advisory) and DOMPurify updated: `npm audit` is clean.
- Internal `app.*` helpers (roster, personal codes, rate limiter) are no longer callable by signed-in users.
- Owners can update only a member's role and the team profile columns (not `user_id`, `team_id`, `created_by`).
- The club founder cannot be demoted or removed by another owner.
- Per-device rate limiting no longer trusts the client-supplied start of `X-Forwarded-For`.
- Security headers on every page (no framing, nosniff, HSTS, referrer and permissions policies); player links send no referrer.
- The personal `?p=` code is removed from the address bar once the phone has remembered it.
- New accounts need 8+ character passwords; optional Turnstile CAPTCHA on sign-in and sign-up.

## Bugs
- Away matches: the live score is shown in the same order as the team names.
- "Their goal" can no longer be recorded twice by a double tap; deleting a timeline event asks first.
- A live match refreshes every 15 s, so a second coach's phone stays in sync.
- Unsaved lineup edits survive switching tabs, and the browser warns before closing the page.
- Public schedules work whatever the slug's letter case; discovery errors are no longer cached by the CDN.
- An invite code is not used up by someone who is already in the club.

## Performance
- The player link page no longer downloads the Supabase client: 278 KB → 216 KB of JavaScript (gzip).
- 12 missing foreign-key indexes (player deletes/archiving no longer scan whole tables).
- Fonts are self-hosted (no render-blocking request to Google, no visitor IPs sent to Google).
- Stats and team export fetch in parallel.

## UX and accessibility
- Personal links show the answer the player already gave.
- Dialogs trap and restore keyboard focus; translated Close button; visible focus on inputs; labelled login fields.

## Repo
- GitHub Actions CI: lint, type-check, tests, audit and build on every push and pull request.
- `.idea/` and `tsconfig.tsbuildinfo` are no longer tracked.

# What changed (Sprint 0 + 1)

## Do these before using it
1. **Firebase console → Authentication → Sign-in method → enable _Anonymous_.**
   The public availability page signs players in anonymously (no account, no form).
2. **Deploy the rules:** `firebase deploy --only firestore:rules,storage`.
   The old rules let any player make themselves owner and any signed-in user read every team.
3. **Squad:** open *Squad*. If you had account-based players, an **Import into squad** button appears.
   Roster ids equal the old user ids, so old stats keep matching.

## New: availability without accounts
- Match page → **Create & share link** → paste in WhatsApp/Viber.
- Player opens `/a/<token>`, taps their name, taps *I can play / Maybe / Can't make it*. The device remembers who they are.
- Coach sees **Available · Maybe · No response · Unavailable** live, can set anyone's status in one tap, and **Copy reminder** lists only the players who haven't answered.
- Security model: the token is 128 random bits and can be fetched but not listed; anonymous players can only write a status for someone on that link's roster. Anyone holding the link can answer as any listed player — acceptable for a group-chat link, and `closed` / a per-player PIN can be added later without changing the flow.

## Fixed
- Club registration created the team before the user was signed in (rejected by the rules).
- Players could set their own `role` to `owner`; every collection is now scoped to the user's team.
- Storage: anyone could overwrite any team logo.
- Auth listener leak; `useMatches` stuck on loading; one realtime listener per match card.
- `npm run lint` had no config; it now runs (0 errors).
- Removed "AI Best XI" (it scored players with an invented default rating).

## Tests
- `npm test` — availability logic (11 tests).
- `npm run test:rules` — Firestore rules (needs Java + the emulator; **not run in the authoring environment**, please run it once locally).

## Not done yet (next sprints)
Visual pitch lineup builder · matchday events (goals/cards/subs) · match report/PDF · real stats · seasons · training RSVP via link · mobile bottom navigation.
