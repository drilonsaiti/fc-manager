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
