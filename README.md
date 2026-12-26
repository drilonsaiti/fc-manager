# FC Manager

A small, fast tool for amateur football teams: squad, availability by link, lineup, matchday, report, stats.
Built for "I have 5 minutes before kick-off". Next.js 16 · Supabase (Postgres) · Tailwind.

## Set up (about 10 minutes, all free)

1. **Create a Supabase project** (free plan).
2. **Run the schema:** Supabase → SQL Editor → run every file in `supabase/migrations/` in order (`0001_init.sql` … `0010_player_page_and_automation.sql`). *(Upgrading? Run only the files after the last one you ran, and run them **before** you deploy the new code.)*
3. **Auth settings:** Authentication → Providers → Email → turn **off "Confirm email"** (coaches sign up with email + password; players never sign up) and set **minimum password length to 8** (the sign-up form asks for 8+; older 6-character passwords can still sign in). Recommended: under Authentication → Attack Protection turn on **CAPTCHA** with provider **Cloudflare Turnstile** (free) and paste its secret key, then set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (step 4) to the matching site key. Turn on both or neither: with only the Supabase side on, nobody can sign in.
   **Password reset:** under Authentication → URL Configuration set **Site URL** to your app's address and add `https://<your-app>/login` to **Redirect URLs** (plus `http://localhost:3000/login` for local work). "Forgot password?" emails a link that opens `/login?mode=reset`. The built-in Supabase mailer only sends a few emails per hour; add your own SMTP under Authentication → Emails for real use.
4. **Env vars:** copy `.env.local.example` to `.env.local` and fill it in
   (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and the **server-only** `SUPABASE_SERVICE_ROLE_KEY`, plus any long random `LINK_HASH_SALT`).
   Set the same variables on your host (e.g. Vercel). Never expose the service-role key to the browser.
   Also set `NEXT_PUBLIC_SITE_URL` to your public address (used in `robots.txt` and the sitemap).
   To run the admin app without the public landing page, team profiles, team discovery, open matches, or opponent challenges, set `NEXT_PUBLIC_ENABLE_PUBLIC_DISCOVERY=false` and rebuild/redeploy. Visitors to `/` are sent to login. It defaults to `true` to preserve existing installs. Player availability links (`/a/<token>`) continue to work.
5. `npm install && npm run dev`, open the app, **New club** → create your account and club.
6. *(Free plan)* Supabase pauses a project after a week of no use. Set the GitHub repository variable `APP_URL`; `.github/workflows/keepalive.yml` then pings `/api/keepalive` twice a week.

## How it works
- **Teams:** one account can run several teams (U19, U17 …). Use the team name at the top (menu on desktop and phone) to switch, add a team, or join another with an invite code. Each team has its own squad, matches, coaches, seasons and stats.
- **Coaches/staff** sign in (owner / coach / staff). Extra coaches join with an invite code from Settings.
- **Players have no accounts.** A match or training has a public link `/a/<token>`. The player taps their name (or opens their **personal link**, see below), then *I can play / Maybe / Can't make it*. The coach sees Available · Maybe · **No response** · Unavailable, can answer for anyone, and **Copy reminder** lists only people who haven't answered.
- **Player pages:** every player also has one page for the whole season, `/me#k=<code>`: all matches and trainings to answer, own numbers, **I'm away** dates (everything in that time is answered "no", also what is added later), a calendar for the phone and reminders. Send the links once from **Squad → Player pages**; it shows who has opened theirs.
- **To do:** the coach's home page lists what is still open (missing answers, no lineup, result not entered, training attendance). Points disappear by themselves.
- **Squad:** *Add several* reads a pasted list (WhatsApp, Excel, notes): one player per line, number and phone optional.
- **Trainings:** repeat every week on chosen days until a date; change or delete one, or that one and all later ones. After a training, *Everyone who said yes was here* fills in the attendance.
- **Calendar:** Settings → Calendar gives a coach the whole club, a player's page their own dates. Calendar apps ask for changes every few hours by themselves.
- **WhatsApp:** set the country code in Settings, and the WhatsApp buttons also work for numbers written as 070 123 456.
- **Leaving:** Settings → *Leave this club* and *Delete my account*. The only owner of a club has to name another owner or delete the club first.
- **Lineup:** pick a formation (or type e.g. `4-1-4-1`), drag players onto the pitch (or tap a player then a spot), bench, copy a previous lineup, **download as image** or share it straight to the group chat.
- **Auto-fill:** one tap fills the empty spots from the players who can play, using their positions (main + extra ones), this season's goals/assists, how regularly they start, and whether they said yes / maybe / nothing. It is plain rules, not an external AI: nothing leaves the app, you see what it did, and **Undo** reverts it. Players you placed yourself stay put.
- **Social post:** on a match, *Social post* writes an announcement, the starting XI or the final result in any of the six languages (editable, copy or share).
- **Matchday:** Kick off → big buttons for goals, cards, subs, own goals → Full time. Stats are computed from the events.
- **Report:** view, copy as text for the group chat, PDF, print.
- **Seasons:** one is active; start a new one in Settings. Stats and lists are per season.

- **Languages:** English, Shqip, Македонски, Deutsch, Italiano, Türkçe, all complete. A new text needs a line in all six files in `src/i18n/`; the type check and the tests fail otherwise (switch on the login page or in the menu; the public player link follows the phone's language).
- **Install:** open the site on a phone → *Add to Home Screen*.

## Who is answering? (personal links)
A browser cannot read a MAC address or hardware ID, and an IP address changes with 4G or a VPN, so neither can identify a player. Instead the identity is in the link: **Availability → Personal links** gives every player their own link (and a WhatsApp button when the player has a phone number). Opening it needs no name tapping and works on any phone or network. The phone remembers who the player is for next time. In **Settings → Personal links only** the shared link stops listing names, so nobody can answer for someone else. IP addresses are used only, hashed, for rate limiting.

## Reminders (optional)
Short messages on the phone: a new, moved or cancelled match, "Can you play?" two days before a match (one day before a training) for those who have not answered, and time and place on the day. Coaches can be told when a player who had said yes drops out in the last two days. Questions wait until the morning, nobody gets the same message twice, and everyone switches them on for themselves (on an iPhone the page has to be on the Home Screen first).

They are off until you set them up (about 5 minutes):
1. `npx web-push generate-vapid-keys`, then set `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:you@example.com`) and a long random `CRON_SECRET` on your host, and redeploy.
2. In the GitHub repository set the variable `APP_URL` and the secret `CRON_SECRET` (the same value). `.github/workflows/reminders.yml` then asks the app once an hour to send what is due. Any other scheduler works too: `GET /api/reminders` with the header `Authorization: Bearer <CRON_SECRET>`.

## Spam protection on public links
Unguessable 128-bit token · hidden honeypot field · minimum time-to-tap · same-origin check · answers only for people on that club's roster · per-device (60/min; 300/min with a personal code, because a whole squad can share one Wi-Fi) and per-link (300/min) rate limits in the database · IPs are hashed with a secret salt and never stored · bots receive a normal-looking success and nothing is written.
The browser never talks to the public tables: only the server routes, using the service key, can call the `public_*` functions.

## Security model
Every table carries `team_id`; Row Level Security restricts reads to club members and writes to owner/coach/staff. Composite foreign keys make cross-club references impossible. Tested against a real Postgres engine (`npm test`).

Player links (`/a/<token>`) and the signed-in app are sent with `X-Robots-Tag: noindex`, so a link that leaks is never listed by a search engine. Owners can download everything the club has stored (Settings → Your data), and the founder can delete the club and all of its data (Settings → Delete club).

Personal player links and invite links carry their code after a `#` (`/a/<token>#p=<code>`, `/login?mode=join#invite=<code>`), which browsers never send to a server, so the codes do not end up in access logs. Links in the older `?p=` / `?code=` form still work. If a link reaches the wrong person: *Replace this link* (Availability), *New personal link* (Squad → Edit), or *New personal links for everyone* (Settings → Your data). For a player who has left, archive them and use *Erase personal data* (Squad → Edit): name, number, phone and link go, the statistics stay.

Every page is sent with a Content Security Policy (`next.config.ts`). If you add a service that loads scripts or receives data in the browser (analytics, maps, error tracking), add its address there or the browser will block it.

A player's page and answers open with the player's private code, sent in a header. A calendar address cannot use a header, so it has a separate token that opens dates and places only; *New personal link* and Settings → Calendar → *New address* replace it. The server sends reminders only to the browsers' own push services (Google, Mozilla, Apple, Microsoft), never to an address a visitor makes up.

## Design
Colours are named by meaning in `tailwind.config.ts` (`ground`, `panel`, `chalk`, `card`, `yes`, `maybe`, `no` …) and shared by every page; buttons, fields and panels are classes in `src/app/globals.css`; page building blocks are in `src/components/ui/`. Use those instead of new colours, keep one `btn-primary` per screen, and ask with `ask()` (`Confirm.tsx`) instead of `confirm()`.

## Speed
Policies compare `team_id` with a list of the user's clubs that is worked out once per query (`app.my_teams()`), not once per row; use the same form for new tables. Put the server functions in the region of your Supabase project (Vercel → Settings → Functions → Region): every database round trip crosses that distance.

## Scripts
`npm run dev` · `npm run lint` · `npm test` (355+ tests incl. SQL/RLS) · `npm run build`

GitHub Actions (`.github/workflows/ci.yml`) runs lint, type-check, tests and a production build on every push and pull request.

## Not included on purpose
Transfers, finances, player attributes/ratings, match simulation.

## Landing page & owner invites

- `/` is a public landing page (all six languages, follows the language switcher). Code in `src/components/landing/`, copy under the `lp.*` keys in `src/i18n/*`. Signed-in users see "Open the app" instead of sign-up buttons.
- Run **`supabase/migrations/0003_owner_invites.sql`** (after 0001 and 0002). Owners can now pick **Owner / Coach / Staff** when creating an invite code (Settings → Members) and change a member's role later.
