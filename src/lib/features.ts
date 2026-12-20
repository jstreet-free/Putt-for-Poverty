// Lobbies are switched off while the site runs the Event Week (see
// docs/PLAN-event-week.md). The code stays; nothing in the app links to it,
// its routes redirect home, and its API answers 404. The server side reads
// LOBBIES_ENABLED from the environment (api/_lib/features.ts) — set both to
// bring lobbies back.
export const LOBBIES_ENABLED = false;
