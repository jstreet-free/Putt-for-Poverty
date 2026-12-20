// Mirror of src/lib/results.ts. Duplicated (not imported) because the /api
// functions are bundled separately from the Vite client. Keep the two files
// identical below this header (apart from the '.js' on imports):
// test/results.test.ts checks they match.

// The Ranking and the Published Results (CONTEXT.md). One function for
// both, so what admins see is exactly what Publish writes.

import { ScoredRound, bestRound, rankPlayers, scoreRound } from './eventScoring.js';
import { ProfileLike, verificationStatus } from './profile.js';
import { CourseLike, TeeKey } from './tees.js';

export interface ResultRound {
  id: string;
  userId: string;
  courseId: string;
  tee: TeeKey;
  strokes: (number | null)[];
  handicapIndex: number;
  handicapOverride?: number;
  status: 'submitted' | 'approved' | 'rejected';
}

export interface ResultPlayer extends ProfileLike {
  name?: string;
  golfClub?: string;
  avatarUrl?: string;
}

export interface RankingRow {
  position: number;
  countback: boolean;
  userId: string;
  name: string;
  golfClub: string;
  avatarUrl?: string;
  points: number;
  bestRoundId: string;
  verified: boolean;
}

export interface Ranking {
  rows: RankingRow[];
  // Players with an approved, scorable round who are left out because they
  // aren't verified (only when verified players only are asked for).
  unverified: string[];
}

// Each player's Best Round among their approved rounds that can be scored,
// then everyone in order. verifiedOnly leaves out players an admin hasn't
// verified, as the Published Results must.
export function buildRanking(input: {
  rounds: ResultRound[];
  players: Map<string, ResultPlayer>;
  courses: Map<string, CourseLike>;
  verifiedOnly: boolean;
}): Ranking {
  const best = new Map<string, { roundId: string; points: number[] }>();
  for (const round of input.rounds) {
    if (round.status !== 'approved') continue;
    const course = input.courses.get(round.courseId);
    const scored: ScoredRound | null = course
      ? scoreRound({ strokes: round.strokes, handicapIndex: round.handicapIndex, handicapOverride: round.handicapOverride, course, tee: round.tee })
      : null;
    if (!scored) continue;
    const candidate = { roundId: round.id, points: scored.points };
    const current = best.get(round.userId);
    best.set(round.userId, current ? bestRound([current, candidate])! : candidate);
  }

  const unverified: string[] = [];
  const entries: (Omit<RankingRow, 'position' | 'countback' | 'points'> & { points: number[] })[] = [];
  for (const [userId, card] of best) {
    const player = input.players.get(userId);
    const verified = verificationStatus(player) === 'verified';
    if (input.verifiedOnly && !verified) {
      unverified.push(userId);
      continue;
    }
    entries.push({
      userId,
      name: player?.name || 'Unknown player',
      golfClub: player?.golfClub || '',
      ...(player?.avatarUrl ? { avatarUrl: player.avatarUrl } : {}),
      points: card.points,
      bestRoundId: card.roundId,
      verified,
    });
  }

  const rows = rankPlayers(entries).map(({ points, ...row }) => ({
    ...row,
    points: points.reduce((total, p) => total + p, 0),
  }));
  // Same place: alphabetical, so the order never looks like a hidden ranking.
  rows.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  return { rows, unverified };
}
