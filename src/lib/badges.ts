// Mirror of api/_lib/badges.ts. Duplicated (not imported) because the /api
// functions are bundled separately from the Vite client. Keep the two files
// identical below this header: test/leaderboard.test.ts checks they match.

// Badges (CONTEXT.md): small rewards a player keeps for good, whatever
// happens to the leaderboards. Only approved rounds earn them.

export type BadgeId =
  | 'first-round' | 'rounds-3' | 'rounds-5' | 'rounds-10'
  | 'personal-best' | 'points-36' | 'courses-3' | 'top10' | 'marker';

export const BADGES: { id: BadgeId; label: string; how: string }[] = [
  { id: 'first-round', label: 'First round', how: 'Get your first round approved' },
  { id: 'rounds-3', label: '3 rounds', how: 'Get 3 rounds approved' },
  { id: 'rounds-5', label: '5 rounds', how: 'Get 5 rounds approved' },
  { id: 'rounds-10', label: '10 rounds', how: 'Get 10 rounds approved' },
  { id: 'personal-best', label: 'New personal best', how: 'Beat your best round' },
  { id: 'points-36', label: '36 points', how: 'Score 36 points or more in a round' },
  { id: 'courses-3', label: 'Explorer', how: 'Play three different courses' },
  { id: 'top10', label: 'Top 10', how: 'Reach the top 10 on the leaderboard' },
  { id: 'marker', label: 'Good marker', how: "Mark another player's round, with your CDH number on it" },
];

interface BadgeRound { courseId: string; datePlayed: string; submittedAt: string }

export function earnedBadges(input: {
  approved: BadgeRound[];                              // the player's, any event
  scored: { round: BadgeRound; points: number }[];     // those with points
  markedForOthers: boolean;
  position: number | null;                             // on the leaderboard now
  hadTop10: boolean;                                   // reached it before
}): BadgeId[] {
  const { approved, position } = input;
  const inOrder = [...input.scored].sort((a, b) =>
    a.round.datePlayed.localeCompare(b.round.datePlayed) || a.round.submittedAt.localeCompare(b.round.submittedAt));
  let best = -1;
  const beaten = inOrder.some(({ points }, i) => {
    const better = i > 0 && points > best;
    best = Math.max(best, points);
    return better;
  });

  const earned: [BadgeId, boolean][] = [
    ['first-round', approved.length >= 1],
    ['rounds-3', approved.length >= 3],
    ['rounds-5', approved.length >= 5],
    ['rounds-10', approved.length >= 10],
    ['personal-best', beaten],
    ['points-36', input.scored.some((s) => s.points >= 36)],
    ['courses-3', new Set(approved.map((r) => r.courseId)).size >= 3],
    ['top10', approved.length > 0 && (input.hadTop10 || (position !== null && position <= 10))],
    ['marker', input.markedForOthers],
  ];
  return earned.filter(([, yes]) => yes).map(([id]) => id);
}
