# Lobbies

> **Switched off** while the site runs the Event Week (see
> [PLAN-event-week.md](PLAN-event-week.md)). The code is kept; to bring lobbies
> back, set `LOBBIES_ENABLED` in `src/lib/features.ts` and the deployment
> environment, and restore the `/api/lobby-maintenance` cron in `vercel.json`:
> `{ "path": "/api/lobby-maintenance", "schedule": "0 3 * * *" }`.

Scheduled meetups where a small group of paid-up players compete over a
round, see each other's live position during it, and get a permanent
scorecard afterwards. This doc covers the lifecycle, the data model, the
server endpoints, and how to deploy/run this piece.

## Lifecycle

```
scheduled --(host presses Start, 15min before .. 12h after eventDate)--> live
scheduled --(nobody ever starts it, 12h after eventDate)--> expired
live      --(host presses Finish, or 12h after startedAt)--> finished
finished / expired --(7 days later)--> deleted (history already copied out)
```

A lobby only ever moves forward through this chain, never back. Every
transition — and every write to `status`, `startedAt`, `finishedAt`,
`expiresAt`, a member's `chargeStatus`, a `results` doc, or a
`users/{uid}/history` entry — happens **server-side**, via `firebase-admin`
in one of the `/api/*-lobby.ts` endpoints. `firestore.rules` sets all of
those to `create/update/write: false` for clients; the rules exist to
validate everything else (rosters, invite codes, live-event reads/writes,
the handful of details a host can still edit before start).

**Credits are charged once, at Start, atomically.** Not on join, not on a
schedule. This is what stops one credit paying for many lobbies (enforced by
the "one active lobby" rule below) and what stops a double-charge if
something fails partway (the whole charge-and-transition is one Firestore
transaction — either every member gets resolved and the lobby goes live, or
none of it happens).

**The one exception is joining a lobby that's already live.** Start has
already run, so `join` charges the late joiner itself, in the same
transaction that writes their member doc (`chargeStatus: 'charged'`).
Joining needs an available credit anyway, so a late joiner is never a
spectator. A lobby stays joinable, scheduled or live, until its `expiresAt`.

**A user may be in only one lobby with status `scheduled` or `live` at a
time.** `api/_lib/lobbies.ts`'s `getActiveLobbyId()` enforces this on both
create and join (inside the join transaction) by reading the user's own membership index
(`users/{uid}/lobbyMemberships`) — cheap, and doesn't need a Firestore index
of its own.

**A member without a credit at Start isn't removed — they become a
spectator.** Their member doc gets `chargeStatus: 'insufficient_credit'` (or
`'no_participant_record'` if they have no participant doc at all). A
spectator can watch the map and leaderboard for that lobby but the rules
block them from writing a scorecard or sharing location
(`isChargedMember()` in `firestore.rules`).

## Data model

| Path | Written by | Notes |
|---|---|---|
| `lobbies/{id}` | server (create/start/finish/maintenance/set-pars); client (host editing `name`/`isClosed`/`eventDate` while `scheduled`) | `status`, `holes`, `pars`, `club`, `expiresAt`, `startedAt`, `finishedAt` |
| `lobbies/{id}/secret/join` | client (host, only while `scheduled`) | invite code for closed lobbies; only the creator/admin can ever read it back |
| `lobbies/{id}/members/{uid}` | server (join/add/create/set-pars); client can `delete` only (leave/kick, only while `scheduled`) | `chargeStatus` set at Start, or at join for a late joiner; `pars`/`club` only if the player set their own par |
| `lobbies/{id}/locations/{uid}` | client (the player themself, only while `live` and charged) | live GPS, rounded to ~1m, one write per 15s/10m of movement |
| `lobbies/{id}/scorecards/{uid}` | client (the player themself, only while `live` and charged) | raw per-hole strokes; `total`/`holesPlayed` recomputed authoritatively server-side at Finish, never trusted from the client |
| `lobbies/{id}/teams/{teamId}` | server only (`team-*` actions, Start) | team events: `name`, optional Team Course (`course` + `pars`); at Start `playingHandicap`, `players` (how many were charged), `unable` |
| `lobbies/{id}/teamCards/{teamId}` | client (a charged player on that team, only while `live`, not if the team is `unable`) | the one card a team shares: `strokes`, `enteredBy` (hole → uid), display-only `total`/`holesPlayed`; merged per hole so teammates don't overwrite each other |
| `lobbies/{id}/results/final` | server (Finish) | the archived, ranked standings; team events add `format`, `teamStandings` (net) and `teamStandingsGross` |
| `lobbies/{id}/notifications/state` | server (`lobby-notifications`) | per player: what was last announced, when their score last changed, which quiet spell was already reminded about |
| `users/{uid}/lobbyMemberships/{lobbyId}` | server (create/join); client can `delete` only | index used to find "my active lobby" without a collection-group query |
| `users/{uid}/history/{lobbyId}` | server (Finish) | one entry per member per finished lobby, including spectators (`myPosition`/`myTotal: null`) — this is what survives lobby deletion |
| `pushTokens/{fcmToken}` | client (write only, under their own uid); read by the server | one doc per device, owned by whoever signed in on it last |

**Scoring is stroke play to par, like a normal tournament.** Each hole has a
par (default 4; the host can set each hole's par when creating the lobby and
change it during the event). A player's score is their strokes minus the par
of the holes they've played, so the leaderboard shows `-3`, `E`, `+5`. The
lowest score to par wins, and tied players share a position (`T2`).

**Every par comes from the Course List.** `courses/{id}` holds each course's
name, 9 or 18 holes, a complete par for every hole, and whether an admin has
checked it (see `CONTEXT.md` and `docs/adr/0001`). Choosing a course copies
its par onto the lobby (`course` + `pars`) or a member, so later edits to the
course never change a round already set up. A 9-hole course in an 18-hole
lobby is played twice; an 18-hole course in a 9-hole lobby is its front nine
(`parsForLobby()`, in `api/_lib/courses.ts` and `src/lib/courseMath.ts`: keep
them identical). A lobby with no course plays par 4 on every hole.

**Each player can have their own course** (a Player Course), when they're
not at the event's. Who can change what, through the `set-course` action:

- **The player**: their own course, until they've entered a score.
- **The host**: the event course, until someone playing it has entered a score.
- **An admin**: any of it, at any time, and **everyone on one course**. A
  change made after the player scored sets `courseChangedByAdmin`, which the
  leaderboard shows.

**Adding a course.** A player who can't find their course adds it: found on
the map (`api/_lib/courseMap.ts` asks OpenStreetMap's Overpass servers, from
the server, identifying the app) or typed in. Missing holes are filled in by
hand before it's added. A player's course is **unchecked** (badged on the
leaderboard) until an admin checks it in Admin > Courses; an admin's is
checked at once. The map is only ever asked when someone adds a course.
During a live round the player's panel compares their location with the
listed courses and, if they're standing at a different one, offers it in one
tap. It's never switched for them.

- **Live:** everyone who has started is ranked on score to par so far, with
  "thru N" alongside. Players who haven't started sit at the bottom with no
  place.
- **Final:** a player who completed every hole is ranked. A player who didn't
  is a **DNF** and has no place, listed below everyone who finished.

The logic is `rankScorecards()`, `tallyStrokes()` and `getPlayerPars()`, duplicated in
`src/lib/lobbyScoring.ts` (client) and `api/_lib/scoring.ts` (server). Keep the
two identical. `test/scoring.test.ts` pins the behavior down (run with
`node --import tsx --test test/scoring.test.ts`; `test/courseMap.test.ts`
covers reading courses and pars out of an Overpass response and fitting a course's par to a lobby, and
`test/notificationPlan.test.ts` covers which pushes are due). Stableford would
be a change to `rankScorecards()` alone.

**Team events** (`lobby.format`, chosen at creation; missing = `'individual'`).
The first team format is the **Texas Scramble** (2-4 players, one ball, one
card). Terms are in `CONTEXT.md`.

- **Before Start** players make or join a team; the host or an admin can move
  anyone, or **balance by handicap** (a snake draft that replaces the teams).
  Each team can choose a Team Course; a team's players can change it until the
  team scores, an admin any time (`courseChangedByAdmin`). Player Courses
  aren't used in team events.
- **Start is blocked** until every member is in a team. At Start each charged
  member's handicap is snapshotted (`members.handicap`: an admin's
  `handicapOverride` for this event, else the profile's), each team gets its
  **Playing Handicap** (WHS scramble allowances: 4 players 25/20/15/10%,
  3 players 30/20/10%, 2 players 35/15%, lowest handicap first; halved for
  9 holes), teams with too few charged players are `unable`, and empty teams
  are deleted. Teams then lock: nobody can join a live team event.
- **Every player uses a credit.** Any player on the team enters the team's
  score; the card records who entered each hole.
- **Won on net.** Live, net is pro rata (`PH × holes played / holes`). Final
  places are decided by **countback** over the last 9, 6, 3 and 1 holes (6, 3, 1
  for 9 holes), to par and with the handicap shared the same way; a tie stays
  shared only if every stretch is level. Gross standings are kept alongside.
  Each member's history entry carries the team's place and net score, plus
  `myTeam`.

The logic is `rankTeams()` and `scramblePlayingHandicap()`, duplicated in
`src/lib/teamScoring.ts` and `api/_lib/teamScoring.ts` (keep them identical;
`test/teamScoring.test.ts` checks that and pins the rules). Four-Ball Better
Ball or Team Stableford would be a new entry in `TEAM_FORMATS` and a new basis
in `rankTeams()`.

## Server endpoints (`/api`)

All POST, all require `Authorization: Bearer <Firebase ID token>` (the
client sends this via `src/lib/lobbyApi.ts`), all return `{ error }` JSON on
failure with a real status code. Every lobby action goes to **`/api/lobby`**
with an `action` field (the code for each is in `api/_lib/lobbyActions/`), and
course actions go to **`/api/courses`**: one function each, because Vercel's
free tier allows 12.

- **`create`**: validates the request, the caller's credit, and that
  they have no other active lobby; writes the lobby + creator's member doc +
  membership index entry (+ invite code if closed) in one batch. Optional
  `courseId` from the Course List.
- **`join`**: same validation, plus the invite code check for closed
  lobbies; no-ops (200) if already a member. Works while `scheduled` or
  `live` (until `expiresAt`); joining a `live` lobby charges the credit
  immediately, in one transaction with the member write.
- **`add-member`**: the host (or an admin) adds a registered player
  directly, no invite code. Shares `addPlayerToLobby()` in
  `api/_lib/lobbies.ts` with `join`, so the player still needs their
  own available credit and no other active lobby, and is charged at once if
  the lobby is `live`.
- **`set-course`**: every course change, by `target`: `'event'`, `'player'`
  (`courseId: null` = back to the event's), `'team'` (with `teamId`) and
  `'everyone'` (admin only).
- **`team-create`**, **`team-assign`**, **`team-rename`**, **`team-delete`**,
  **`team-balance`** (team events, while `scheduled`) and **`set-handicap`**
  (admin; a handicap for this event only, also while `live`, which recomputes
  the Playing Handicaps). Who may do what is at the top of
  `api/_lib/lobbyActions/teams.ts`.
- **`/api/courses`** `near` (map courses around a point) and `add` (a new
  course; unchecked unless an admin adds it; a map course already listed is
  returned, not added twice).
- **`start`** — one Firestore transaction: reads the lobby, every
  member, and every member's participant doc; charges (`usedRounds +1`) or
  marks each member; flips the lobby to `live`. Only the host or an admin,
  and only inside the 15-min-before .. 12h-after window.
- **`finish`**: one transaction: recomputes every charged member's
  score from raw strokes, ranks them, writes `results/final` and a
  `history` entry per member, flips the lobby to `finished`. Exported as a
  plain function too (`finishLobby()`) so `lobby-maintenance` can call it
  directly. Callable by the host/admin any time, or by **any member** once
  `expiresAt` has passed — this is the client-side fallback for a live event
  nobody wrapped up (see below).
- **`delete`**: host (only while `scheduled`) or admin; cleans up
  every member's membership-index entry before recursively deleting the
  lobby.
- **`lobby-notifications`** — sends whatever pushes are due (see
  [Push notifications](#push-notifications)). Takes `CRON_SECRET` for every
  live lobby, or a member's ID token plus `lobbyId` for just that lobby.
- **`lobby-maintenance`** — the catch-up job: expires `scheduled` lobbies
  whose window ran out, finishes `live` lobbies whose window ran out, and
  deletes `finished`/`expired` lobbies past their 7-day cleanup deadline.
  Runs once a day via Vercel Cron (`vercel.json`) against `CRON_SECRET`, and
  has a "Run Maintenance Now" button in the Admin panel for admins.

## Push notifications and score reminders

People forgetting to enter scores is the problem these solve (CONTEXT.md:
Nudge, Card Check). Everything works on **units**: a charged player in an
Individual lobby, or a team in a team event (one shared card; its reminders go
to every charged player on it, and a team too small to play has none).

Automatic pushes, only while a lobby is `live`:

- **Score update.** When a unit's strokes change, everyone else in the lobby
  gets "Alex is -2 thru 7" (or "Alex finished at -2"). A team's is on net
  ("Eagles is -3 net thru 7") and doesn't go to its own players.
- **Reminder after 15 minutes** (`QUIET_MS`) with no change to the unit's
  card. A hole takes about 13 minutes, so a player keeping up never sees one.
  Once per quiet spell; the next real score starts a new spell. Before the first
  score the spell runs from the start of the event, or from a late join.
- **Second reminder after 30 minutes** (`ESCALATE_MS`), firmer, and the host
  is told ("Sam hasn't entered a score for 30 minutes") unless it's the host's
  own card. If both are due at once (say the scheduler was down), only this
  one goes.
- Nobody who has finished, and no spectator, is reminded. During the Card
  Check nobody is chased for being quiet; score updates still go out.

From people:

- **The host's Remind** (`nudge` action; host or admin, while live): one
  player or team, or **everyone behind** (not finished, and quiet 15 minutes or
  more than a hole behind whoever has entered the most). "Jo is waiting for your
  score. Next up: hole 7." Pressing again within 2 minutes (`NUDGE_GAP_MS`)
  doesn't buzz them twice. The reply names anyone whose alerts are off, so the
  host can tell them in person.

What players and hosts see:

- **Bells.** `PushPrompt` is part of joining: a firm prompt (with the iPhone
  Home Screen steps), not a requirement. It calls the `alerts` action, which
  records on the member whether any device of theirs is registered
  (`members.alertsOn`); sending switches it off when every device turns out to
  be dead. The host sees a bell by each name, and before Start "3 of 5 players
  have score reminders on".
- **"Last score N min ago"** on the leaderboard, amber from 15 minutes. It
  reads the card's `updatedAt`, which is why `Scorecard` only saves after a tap,
  never just for being opened.
- **"Enter hole N"** at the top of a live lobby (amber when quiet), which
  opens the scorecard on that hole. Opening `/lobbies` during a live round opens
  the round.

**Card Check.** The host's Finish doesn't lock the results if any card has
missing holes. It sets `lobby.cardCheckEndsAt` (30 minutes, `CARD_CHECK_MS`, or
the lobby's `expiresAt` if sooner), and pushes each unit with gaps "Your card
is missing holes 4 and 11...". The lobby stays `live`, so cards can still be
completed; nobody can join. The results lock (`finishLobby()`) when it ends, by
whichever gets there first: the every-minute scheduler, a member who has the
lobby open (the client calls `finish` with `lock`), or the daily maintenance
job. The host can lock early ("Make results final now", `lock: true`). If every
card is complete, Finish locks straight away. Missing holes at lock are a DNF,
as before.

Both come from `processLobby()` in `api/_lib/lobbyNotifications.ts`, which has
two callers:

1. **The player's phone**, about 4 seconds after they stop changing a score,
   so score pushes go out right away.
2. **A scheduler, every minute.** This is what notices silence, since nothing
   happens on any phone when nobody does anything. It also sends any score
   push a phone didn't get to, for example if it locked first.

The timings are constants in `api/_lib/notificationPlan.ts` (`QUIET_MS` also in
`src/lib/reminders.ts`, for the amber). The plan is pure and tested in
`test/notificationPlan.test.ts`; `api/_lib/lobbyCards.ts` loads a lobby's cards
for it, and `api/_lib/push.ts` sends.

**What counts as a change.** Strokes are compared with what was last
announced; `updatedAt` alone means nothing (older versions of `Scorecard`
re-saved the card whenever it opened). A second change from the same player within 30 seconds
(`SCORE_PUSH_GAP_MS`) waits for a later run, so a correction doesn't buzz
everyone twice. The state is updated in a transaction before sending, so
overlapping runs can't send a push twice, but a send that fails isn't retried.

**On the phone.** Messages are data-only, and `public/sw.js` is the only thing
that shows them. It must show one for every message, or iOS drops the
subscription. The sound is the phone's default notification sound: web push
can't set a custom one, and a phone on silent or Do Not Disturb stays quiet.
Players opt in on the lobby page (`PushPrompt`), and iPhones only offer web
push (iOS 16.4+) to a site added to the Home Screen, which the prompt explains.
Installed from there the app has its own sign-in, separate from Safari's.

**Setup:**

1. `firebase deploy --only firestore:rules` (for `pushTokens`).
2. In the Firebase console, go to Project settings > Cloud Messaging > Web
   Push certificates and generate a key pair. Set the public key as
   `VITE_FIREBASE_VAPID_KEY` on Vercel and redeploy.
3. Create a free job on [cron-job.org](https://cron-job.org): `GET
   https://<your-domain>/api/lobby-notifications`, every minute, with the
   header `Authorization: Bearer <CRON_SECRET>`. A healthy run returns
   `{"lobbies":0,"errors":[]}`.

The scheduler has to be external because Vercel's free tier rejects cron jobs
that run more than once a day, so this can't go in `vercel.json` unless the
project moves to a paid plan. Without it, score pushes still work but quiet
reminders never fire, and a Card Check locks when someone opens the lobby or
at the daily maintenance run. A run reads about two documents per member per live
lobby, and one read when nothing is live.

Vercel's free tier allows 12 functions; `/api` has 7 (the lobby and course
actions each share one), which is also why both callers share one endpoint.
A 13th fails the deployment.

## Deploying

```
firebase deploy --only firestore:rules,firestore:indexes
```

Composite indexes live in `firestore.indexes.json` (two, both on `lobbies`:
`status`+`expiresAt` for maintenance's queries, `status`+`eventDate` for the
lobby list). If you add a new query shape and Firestore complains, it gives
you a console link that writes the index for you — copy it into
`firestore.indexes.json` afterwards so it's tracked and redeployed
automatically next time, rather than only living in the console.

Storage rules (`storage.rules`) are unrelated to this feature but live in
the same `firebase.json` now — deploy with
`firebase deploy --only firestore:rules,firestore:indexes,storage` if
you've also changed those.

**Env vars:** `CRON_SECRET` (Vercel) authorizes the daily
`lobby-maintenance` cron call — set it in your Vercel project and it's sent
automatically as `Authorization: Bearer $CRON_SECRET` by Vercel Cron.
Without it, maintenance still runs when an admin clicks the manual button.
The notification scheduler uses the same secret, but it has to be entered in
the scheduler by hand. `VITE_FIREBASE_VAPID_KEY` is covered under
[Push notifications](#push-notifications).

## Running the rules tests

`test/firestore-rules.test.mjs` uses `@firebase/rules-unit-testing` against
a real Firestore emulator (Node's built-in test runner — no new framework
dependency). One command runs both:

```
npx firebase-tools emulators:exec --only firestore "node --test test/firestore-rules.test.mjs"
```

Covers (among others): a member can't leave a live lobby, a non-member can't
read another lobby's locations, a spectator can't write a scorecard, a
client can't set `status` or a lobby directly, a client can't change
`usedRounds`. Each negative case has a positive control next to it (e.g. "a
charged member CAN write a scorecard") so a rule that's accidentally too
strict fails just as loudly as one that's too permissive.

## The once-a-day cron gap, and how it's covered

Vercel's free tier only runs cron jobs once a day, so `lobby-maintenance`
alone could leave a `live` lobby unfinished (or a `scheduled` one
un-expired) for up to 24h. Three things cover that gap without needing a
paid cron:

1. `finish`'s auth check lets **any member** (not just the host)
   trigger it once `expiresAt` has passed.
2. The Lobbies page's detail modal calls that automatically the moment
   anyone opens a `live` lobby past its `expiresAt` — see the
   `autoFinishTried` effect in `src/pages/Lobbies.tsx`.
3. The same modal shows a plain "this lobby's window has passed" state for a
   `scheduled` lobby past its `expiresAt`, rather than waiting for
   maintenance to relabel it `expired`.

So in practice a stale lobby self-heals the next time anyone looks at it,
and the cron is a backstop for lobbies nobody ever opens again.

## Manual test checklist

1. Create a lobby (try both open and private/with holes 9 and 18).
2. On a second account, join it (with the share code, for a private one).
3. On the second account, try to create or join a *different* lobby — should
   be blocked with "You're already in an active lobby."
4. As the host, press Start (only enabled inside the window) — confirm both
   accounts' credits (`participants.usedRounds`) went up by one.
5. Enter strokes on both accounts; confirm each sees the other's live
   position on the map and both show up correctly ranked on the leaderboard.
6. Press Finish — confirm the modal shows final standings, and check
   **My Rounds** on both accounts.
7. Confirm the lobby has disappeared from the main `/lobbies` list.
8. With a phone on each account and alerts turned on (screen locked), enter a
   score on one: the other should buzz within a few seconds and the scorer's
   shouldn't. Then enter nothing: each should buzz once, 15-16 minutes after
   their own last score.
