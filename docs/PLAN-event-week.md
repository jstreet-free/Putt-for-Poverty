# Build plan: the July 2027 Event Week

The site moves from lobbies to one **Event Week**, expected at the start of July 2027. Players submit their rounds with proof, admins check them, and nobody but admins sees points until the results are published. No prizes. Terms are as defined in [CONTEXT.md](../CONTEXT.md).

Each phase can ship on its own. Phases 0 and 1 can go live now, so people the charity already knows can sign up and be verified before the event is promoted.

---

## Phase 0: Switch off lobbies and remove prizes

Can ship immediately.

- **Feature flag.** Add `src/lib/features.ts` with `LOBBIES_ENABLED = false`.
- **Routes.** `/lobbies`, `/map` and the lobby history on `/my-rounds` are only registered when the flag is on. Otherwise they redirect to `/`. The `/upload` redirect points to `/` instead.
- **Nav.** In [Navbar.tsx](../src/components/Navbar.tsx), remove "Lobbies" and "Player Map".
- **API.** [api/lobby.ts](../api/lobby.ts), [api/lobby-notifications.ts](../api/lobby-notifications.ts) and [api/lobby-maintenance.ts](../api/lobby-maintenance.ts) return 404 unless `process.env.LOBBIES_ENABLED === 'true'`. Remove the cron from [vercel.json](../vercel.json).
- **Prizes.** Remove "Top 3 Prizes" ([Home.tsx:96](../src/pages/Home.tsx#L96)), "Top 3 Prize Announcement" ([Leaderboard.tsx:148](../src/pages/Leaderboard.tsx#L148)), "Eligible for Prizes" ([Register.tsx:706](../src/pages/Register.tsx#L706)), the prize section in [Rules.tsx:88](../src/pages/Rules.tsx#L88), and the trophy and medal rank icons.
- **Copy.** Replace "48-hour window", and any lobby call to action on the Home page, with event-week wording.

## Phase 1: Complete Profile and verification

Can ship before the event.

- **Profile fields** on `users/{uid}`, with the matching `AppUser` type:
  - `golfClub` is kept as the Home Club.
  - New: `clubPostcode`, `clubLat`, `clubLng`, `gender` (`'male' | 'female'`), `cdhNumber`.
  - The existing `membershipProof*` fields are kept as the Handicap Proof, so no file migration is needed.
  - New: `verification: { status: 'pending' | 'verified' | 'rejected', reason?, reviewedBy?, reviewedAt? }`.
- **Geocoding the postcode.** Use postcodes.io for UK postcodes (free, no key) and fall back to Nominatim, which is already used, for postcodes outside the UK.
- **Register page.** Remove the home-location block. Add the club postcode, gender, CDH number and the Handicap Proof upload, with an instruction to screenshot My England Golf showing name, club and handicap index. Show a Complete Profile checklist, the verification status and any rejection reason.
- **Completeness check.** A pure function `isCompleteProfile(user)`, shared by client and server. Changing the name, Home Club, Club Postcode, CDH number or Handicap Proof sets verification back to `pending`. Changing the handicap index doesn't, because it changes all the time.
- **Players List entry.** The first time a profile is complete, the player's public `participants` record is created, so they can buy credits before they're verified.
- **Payment.** Buy Credits is enabled only with a Complete Profile. [create-checkout-session.ts](../api/create-checkout-session.ts) checks this as well.
- **Rules.** The owner can't write `verification`. Only admins can.
- **Admin.** A verification queue in Admin Users: open the proof, look the player up on England Golf, then **Verify** or **Reject with reason**. Verify replaces the old "Make Participant" button. It also moves any `pendingPaidRounds` onto the participant record.
- **Migration script.** [scripts/remove-home-locations.ts](../scripts/remove-home-locations.ts) deletes `location` from `users` and `participants`. It does a dry run unless given `--apply`. Deleting `participants.score` moves to Phase 5, together with the leaderboard that reads it.

## Phase 2: Course data for Stableford

Net Stableford needs a **Stroke Index** for each hole and a **Slope** and **Course Rating** for each Tee. Women's pars can also differ from men's. Today a Course has pars only.

- **`CourseDoc` additions:**
  - `postcode`
  - `tees.men = { colour: 'yellow', pars, strokeIndex, slope, courseRating }`
  - `tees.women = { colour: 'red', pars, strokeIndex, slope, courseRating }`

  The existing `pars` becomes the men's pars.
- **Event-Ready Course.** "Checked" still means an admin confirmed the pars, so lobby courses keep working. A separate check, `eventReadiness()` in `src/lib/tees.ts`, decides whether rounds on a course get points: it must be 18 holes, checked, and have both Tees complete. `strokeIndex` must use 1–18 once each, `slope` must be a whole number from 55 to 155, and `courseRating` must have at most one decimal place and be within 15 of par.
- **Pars per Tee.** The course's `pars` are the men's. `tees.women.pars` is stored only when the women's pars differ.
- **Admin course editor.** [AdminCourses.tsx](../src/components/admin/AdminCourses.tsx) adds a postcode (looked up to place the course on the map), plus slope, course rating and stroke index for each Tee. Courses are grouped as: waiting to be checked, checked but needing tee details, and ready for the Event Week.
- **Courses a player adds.** `POST /api/courses` `add` now also accepts a postcode and Tees, copied from the scorecard, which is checked the same way. The round form in Phase 4 uses this, and the course stays unchecked until an admin confirms it.
- Update the Firestore rules for `courses` to match.
- **Before July:** admins pre-load the courses they expect players to use.

## Phase 3: Scoring and flag library

Pure code, written test-first.

- `src/lib/eventScoring.ts`, mirrored in `api/_lib/eventScoring.ts`, following the existing mirror pattern. Both copies must change together:
  - `courseHandicap(index, tee)`: index × slope ÷ 113 + (course rating − par), rounded.
  - `playingHandicap(courseHandicap)`: **95%** allowance, rounded. This is the World Handicap System figure for individual Stableford.
  - `strokesReceived(playingHandicap, strokeIndex)`: handles handicaps over 18 (two strokes on some holes) and plus handicaps.
  - `stablefordPoints(strokes, pars, strokesReceived)`, per hole and in total.
  - Countback on net points over the last 9, 6 and 3 holes and the last hole, reusing the existing logic.
  - `bestRound(rounds)` and `ranking(players)`.
- **Points are calculated when needed, never stored.** They're worked out from the round and its Course whenever someone looks at them. When an admin checks an Unchecked Course later, points appear with no extra work. The Published Results are the only stored snapshot.
- **Round Flags.** `roundFlags(round, context)` is a pure function with 7 checks. The thresholds are named constants:
  1. Course more than 50 miles from the Home Club.
  2. Two rounds too far apart for the time between them, or two rounds on the same day.
  3. Check-in missing, or more than 1 mile from the course.
  4. More than 42 Stableford Points.
  5. No England Golf screenshot.
  6. Round played on an Unchecked Course.
  7. The Marker is a Player, and their rounds don't match by course and date. Matched on CDH Number if given, otherwise on normalised name.

  They're named Round Flags, not warnings, because the existing `warnings` collection holds admins' notes about people.
- **Tests:** `test/eventScoring.test.ts` and `test/roundFlags.test.ts`.
- **Built.** Scoring is `api/_lib/eventScoring.ts`, mirrored in `src/lib/eventScoring.ts`. `scoreRound()` returns null unless the course is Event-Ready and the card has 18 holes. A hole entered as empty (picked up) scores 0 points. Countback works on points alone, because Stableford already includes the handicap.
- **Round Flags.** `src/lib/roundFlags.ts`, client only, because admins work them out on their own screens. Flags 2, 3 and 7 split into more specific codes: `same-day` and `impossible-travel` (more than 600 miles per day between two rounds); `no-check-in`, `check-in-far` and `check-in-wrong-day`; `marker-mismatch` and `self-marked`. A course with no map point skips the distance checks, and flag 6 already covers it.

## Phase 4: Rounds and Check-ins

- **Firestore `rounds/{roundId}`.** Fields:
  - `userId`, `courseId`, `tee`, `datePlayed`
  - `strokes[18]`
  - `cardPhotoUrl`, `markerName`, `markerCdh?`, `igolfScreenshotUrl?`, `checkInId?`
  - `handicapIndex` (snapshot), `handicapOverride?`
  - `status` (`'submitted' | 'approved' | 'rejected'`), `rejection?: { reason, creditReturned }`
  - `submittedAt`

  The owner and admins can read a round. No client writes.
- **Firestore `checkIns/{id}`.** `userId`, `lat`, `lng`, `accuracy`, `at`. The owner creates it with `at == request.time`. The owner and admins can read it.
- **Storage.** `round-cards/{uid}/…` and `round-igolf/{uid}/…`, using the same rules as Handicap Proof: the owner writes, and admins open files through the saved download URL.
- **`api/rounds.ts`.** One new function, making 8 of the 12 that Vercel's free plan allows.
  - `submit`: checks the Complete Profile, that the date played is inside the Event Week, that it's before the end plus the Grace Period, that the course exists, the 18 strokes, the Card Photo and the Marker. Then, in one transaction, it takes a credit (`usedRounds < paidRounds`) and creates the round with the handicap snapshot.
  - `review` (admin): approve, or reject with `{ reason, returnCredit }`, optionally setting `handicapOverride`. If the credit is returned, `usedRounds` goes down by one.
  - `publish` / `unpublish` (admin): works out the Ranking on the server (Verified players with an Approved Round), writes `results/eventWeek`, and sets `settings.resultsPublishedAt`.
- **Built.**
  - `submit` and `review` are in [api/rounds.ts](../api/rounds.ts). `publish` moves to Phase 6, alongside its button.
  - A rejection is final, because its credit may already have gone back to the player. Approved rounds can still be rejected later.
  - A Check-in can be used by one round only (`roundId` is set on it), and the round keeps a copy of where and when it was made.
  - Submissions are 18 holes only. The tee comes from the player's gender.
  - Shared submission rules (event window, Grace Period, card, marker) are in `api/_lib/roundRules.ts`, mirrored in `src/lib/roundRules.ts`.
  - `npm run test:emulator` runs the rules tests and `test/rounds.emulator.ts`, which tests the credit and check-in transactions against the Firestore emulator.
- **Player page `/my-rounds`** (repurposed):
  - An "I'm teeing off" Check-in button.
  - A Submit Round form: course picker or add-a-course; Tee taken from gender; date; 18 hole inputs; Card Photo; Marker; optional England Golf screenshot; a choice of the day's Check-ins.
  - The player's own rounds, with status, points (once the course is checked), rejection reasons and credits left.

## Phase 5: Players List and hidden standings

- `/leaderboard` becomes `/players`, and the old URL redirects.
  - **Before publishing:** players with a Complete Profile, in alphabetical order, showing avatar, name and Home Club. No points and no order by score.
  - **After publishing:** the Published Results from `results/eventWeek`: rank, name, Home Club and Best Round points.
- **Points are hidden in the database, not only on the page.** A migration deletes `participants.score`, so the `participants` docs no longer hold a score. Points exist only in `rounds`, which players can't list, and in `results`, which exists only after publishing.
- **Built.**
  - `/leaderboard` redirects to the new [Players.tsx](../src/pages/Players.tsx). It shows the Published Results from `publishedResults/eventWeek` once that record exists; Phase 6 writes it.
  - The old `scores/` records, from the removed Score Input, were publicly readable. They're now admin-only, and the profile page no longer lists them.
  - The rules stop anyone, admins included, from adding or changing a `score` on a participant record.
  - [scripts/remove-participant-scores.ts](../scripts/remove-participant-scores.ts) deletes the existing scores. It does a dry run unless given `--apply`.
- **Firestore rules tests** in [test/firestore-rules.test.mjs](../test/firestore-rules.test.mjs):
  - a player can't read another player's round or check-in;
  - a player can't write `verification` or `rounds`;
  - `participants` has no `score`.

## Phase 6: Admin event tools

Built as a new "Event" admin area. It replaces the old "Score Moderation" tab, [AdminScores.tsx](../src/components/admin/AdminScores.tsx), which edited `participant.score`.

- **Ranking.** Worked out on the admin's device from all rounds, courses and users. Shows a Verified badge, Round Flag counts and the Best Round.
- **Approval queue.** Flagged rounds first. Shows the Card Photo next to the holes, and the flags with their reasons. Approve, or Reject with a reason and a return-credit choice (default: return it).
- **Player panel,** opened by clicking an avatar:
  - name, email, Home Club, postcode and a map pin;
  - gender, handicap index, CDH Number, proof and Verify/Reject;
  - credits paid and used;
  - every round with its photo, holes, points, handicap used and flags;
  - admin notes, stored in `adminNotes/{uid}`, admin-only.
- **Club map.** The Leaflet map moves out of the public `/map` into the admin area and plots Home Clubs with their players.
- **Event settings.** Start and end dates become required for the event, and the 48-hour Grace Period is shown. A **Publish results** button, with an unpublish option.

**Built.**

- **Admin tab "Event Week"** ([AdminEventWeek.tsx](../src/components/admin/AdminEventWeek.tsx)) replaces "Score Moderation". `AdminScores.tsx` is deleted. It has four views:
  - **Approval queue:** rounds waiting for a check, flagged ones first. Each one is a [RoundReview](../src/components/admin/RoundReview.tsx) card showing the Card Photo, the England Golf screenshot, the check-in, and the holes with par, SI, shots received and points. It has Approve, Reject (a reason plus "give the credit back", ticked by default) and a per-round handicap override.
  - **Ranking:** every player, verified or not, with flag counts and round counts. A switch includes rounds still waiting for a check.
  - **Players & clubs:** the admin-only [ClubMap](../src/components/admin/ClubMap.tsx) of Home Clubs, plus the players waiting for verification.
  - **Publish results:** a preview of exactly what will be published, warnings (submissions still open, rounds still waiting, unverified players left out), Publish / Publish again, and Unpublish.
- **Player panel** ([PlayerPanel.tsx](../src/components/admin/PlayerPanel.tsx)) opens from any name or avatar. It shows the profile, a map pin, Verify/Reject, credits, admin notes and every round.
- **One ranking function.** [api/_lib/results.ts](../api/_lib/results.ts) (`buildRanking`, mirrored in `src/lib/results.ts`) serves both the admin screen and the server, so the preview always matches what Publish writes. Tests: [test/results.test.ts](../test/results.test.ts).
- **`publish` / `unpublish`** are admin actions on [api/rounds.ts](../api/rounds.ts). Publish writes `publishedResults/eventWeek` (verified players only, no round ids) and `settings/event.resultsPublishedAt`. Unpublish removes both. Publishing again replaces the earlier results. This is covered by `test/rounds.emulator.ts`.
- **Data hook:** [src/lib/eventAdmin.ts](../src/lib/eventAdmin.ts) live-reads rounds, users, participants and courses, then works out points and Round Flags on the admin's device.
- **Admin notes** are stored in `adminNotes/{uid}`, which only admins can read or write. There's a rules test for this.
- **Verify/Reject** moved to [src/lib/verification.ts](../src/lib/verification.ts) and [VerificationBox.tsx](../src/components/admin/VerificationBox.tsx), and are shared with the user directory.
- **Event Settings:** both dates are now required. The form shows the counting days and the submission deadline. The Publish button lives in the Event Week tab rather than in Event Settings, because it needs the ranking next to it.

## Phase 7: Wording and docs

- Rewrite [Rules.tsx](../src/pages/Rules.tsx): net Stableford at 95%, Tees, Best Round, Marker and Card Photo, verification ("your round only counts once you're verified"), rejection and credits.
- Home page: the Event Week, how to take part, and that the charity is the point.
- README, and mark `docs/LOBBIES.md` as switched off.

**Built.**

- [Rules.tsx](../src/pages/Rules.tsx) is rewritten, section by section: the Event Week, before you play, playing and submitting, net Stableford scoring, how rounds are checked, and who sees what.
  - The dates, the Grace Period, the 95% allowance and the tee names are read from the settings and the code, so the page can't drift.
  - It names the kinds of Round Flag but not their thresholds.
- Home page:
  - copy for the week ("any course", £20 a round, checked by hand);
  - a four-step "How to take part" section linking to the rules.
- Other wording:
  - the Footer, Community Needs and the Register pay button no longer talk about a tournament or an entry fee.
- [README.md](../README.md) replaces the AI Studio template. It covers what the app is, the stack, running it, tests, deploying, and an admin run-sheet for the week.
- `docs/LOBBIES.md` was already marked as switched off in Phase 0.

---

## Decisions made while planning

Raise these if any are wrong.

1. **95% allowance** for the Playing Handicap. This is the standard World Handicap System figure for individual Stableford.
2. Courses need a **Stroke Index and women's pars**. Without them, net Stableford can't be scored. Admins have to enter these for each course before July.
3. **Points are never stored.** See Phase 3.
4. Automatic checks are called **Round Flags**, so they aren't confused with the existing admin Warnings.
5. **Verification resets** when the CDH number, the proof or the name changes.
6. **The client's note says June, but this plan aims at early July.** The dates are admin settings either way.
7. Old lobby data in Firestore is left as it is.

## Open questions for the client

- Which courses do they expect players to use? These need loading into the Course List before July.
- Is the price per credit staying the same?

## After launch: countdown and sign-up push

- **Home hero countdown** ([EventCountdown.tsx](../src/components/EventCountdown.tsx)). The dates are built from Event Settings, and the hand-typed badge text is retired. It follows the stages in [src/lib/eventStage.ts](../src/lib/eventStage.ts):
  - before: counts down to midnight UK time on day one. Ticking tiles within 30 days, plain "N days to go" further out.
  - during: "N days left to play".
  - Grace Period: "Last chance".
  - closed, then results.
- **Rotating lines** under the countdown. They start from a starter set, and admins add, edit, delete and reorder them in Event Settings. An empty list shows none.
- **Live stats:** golfers and clubs come from the participant records. The "£ raised" total counts **card payments only**: `/api/verify-payment` keeps `settings/eventTotals.raisedPence`, plus an admin's "raised elsewhere" amount. Credits given by hand never count as money. It stays hidden while the total is £0.
- **[CountdownStrip.tsx](../src/components/CountdownStrip.tsx)** appears under the navbar on public pages, except Home and admin. Visitors can close it, and it comes back the next day.
- **Selling more rounds:**
  - for signed-in players, the Home button reads "Buy another round · £20" and goes to `/register#buy-rounds`;
  - My Rounds shows "Think you can beat it?" after a round.
- **Test dates:** `?testStart=YYYY-MM-DD[&testEnd=…]` on preview and local builds only (`__TEST_DATES_ALLOWED__`, false in Vercel production). It changes what you see, not what the server accepts, and lasts for the rest of the browser tab's session. `?testStart=clear` turns it off.
