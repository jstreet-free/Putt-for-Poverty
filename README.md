# Putt for Poverty

A charity golf week for free@last, which supports children and young people in Nechells, Birmingham.

During one **Event Week**, players play 18 holes at any course. They buy one £20 credit per round, and the money goes to the charity. After each round they submit their card with a photo signed by their marker. Organisers check every round. Each player's best round counts, scored in net Stableford. When the week is over, the organisers publish the results. Until then, players see a Players List with no points or places, plus their own rounds.

- [CONTEXT.md](CONTEXT.md) is the glossary: Player, Verified, Round, Round Flag, Best Round, Published Results and the other terms. The code and docs use these words.
- [docs/PLAN-event-week.md](docs/PLAN-event-week.md) explains how the Event Week was built, phase by phase, and the decisions made along the way.
- [docs/LOBBIES.md](docs/LOBBIES.md) covers the older live-lobby feature. Lobbies are **switched off**; that doc explains how to turn them back on.

## Stack

- React 19, Vite and Tailwind, with react-leaflet for the admin club map.
- Firebase: Auth, Firestore (a named database) and Storage, used from the client and through `firebase-admin`.
- Serverless functions in [api/](api/), deployed to Vercel. The free plan allows 12 functions. [server.ts](server.ts) serves the same routes locally.
- Stripe Checkout for credits.

Code that both the client and the API need is duplicated: `api/_lib/X.ts` has a copy in `src/lib/X.ts`, because the functions are bundled on their own. A test checks each pair still matches. This covers profile, tees, eventScoring, roundRules and results.

## Run locally

Prerequisites: Node.js. For the emulator tests you also need the Firebase CLI and Java.

1. `npm install`
2. Copy [.env.example](.env.example) to `.env` and fill in:
   - `STRIPE_SECRET_KEY`
   - `VITE_STRIPE_PUBLISHABLE_KEY`
   - `FIREBASE_SERVICE_ACCOUNT_KEY`
   - `VITE_FIREBASE_VAPID_KEY`
   - `RAPIDAPI_KEY` (optional): the UK Golf Course Data API, which finds a new course's scorecard. Without it, players enter new courses themselves. Server only; it also has to be set in Vercel.
3. `npm run dev` starts the site and the API on one Express server.

Local runs use the real Firebase project from [firebase-applet-config.json](firebase-applet-config.json), so be careful with test data.

## Tests

| Command | What it runs |
| --- | --- |
| `npm test` | Unit tests: scoring, tees, profile, submission rules, ranking, round parsing |
| `npm run test:emulator` | Firestore rules tests and the round-submission transactions, against the Firestore emulator |
| `npm run lint` | TypeScript type-check |

## Deploying

- **Site and API:** Vercel, from [vercel.json](vercel.json).
- **Rules:** deploy them whenever they change: `firebase deploy --only firestore:rules,storage`.
- **One-off clean-ups for the Event Week:** each does a dry run first; add `--apply` to make the change.
  - `npx tsx scripts/remove-home-locations.ts` deletes the home locations players gave before club postcodes.
  - `npx tsx scripts/remove-participant-scores.ts` deletes the old public scores.
- **Filling the Course List:** `npx tsx scripts/import-api-courses.ts --near 52.4862,-1.8904 --radius 15 --max-requests 70` lists what it would look up; `--apply` does it, at 5 requests a minute. Run it again to carry on.

## Running the Event Week (admins)

1. **Event Settings:** set the start and end dates. Players can submit rounds until 48 hours after the last day.
2. **Courses:** most new courses fill themselves in from the course API, which has 200 requests a month (what's left is shown there). Compare those with a real scorecard and press **Looks right**. For the rest, check the pars and enter the men's (yellow) and women's (red) tees. A tee needs a stroke index, slope and course rating. Rounds on a course that isn't ready can't be scored.
3. **Event Week → Players & clubs:** verify players' CDH numbers and My England Golf screenshots.
4. **Event Week → Approval queue:** approve or reject rounds. Flagged rounds come first.
5. **Event Week → Publish results:** once the week and the 48-hour Grace Period are over, publish. You can publish again or unpublish.
