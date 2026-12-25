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
