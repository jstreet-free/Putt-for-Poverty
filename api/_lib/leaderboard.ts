import { ScoredRound, scoreRound } from './eventScoring.js';
import { BadgeId, earnedBadges } from './badges.js';
import { RankingWeek, ResultPlayer, ResultRound, buildRanking, inWeek } from './results.js';
import { CourseLike } from './tees.js';

// Works out both public leaderboards (CONTEXT.md: Leaderboard, Points Race),
// everyone's badges, and what changed for each player since last time. Pure:
// boardStore.ts reads the database and saves the result.
//
// What is public is chosen here. The Leaderboard carries places and no
// points; the Points Race carries a player's points only from their second
// approved round, because with one round the total would be their best score.

export const FUN_POINTS_FROM_ROUND = 2;
const MAX_PASSED = 8;

export interface BoardRound extends ResultRound {
  markerCdh?: string;
  submittedAt: string;
}

export interface BoardPlayer extends ResultPlayer {
  cdhNumber?: string;
}

export interface BoardPerson {
  userId: string;
  name: string;
  golfClub: string;
  avatarUrl?: string;
}

export interface MainRow extends BoardPerson {
  position: number;
  verified: boolean;
}

export interface FunRow extends BoardPerson {
  rounds: number;
  // Both null until the player's second approved round.
  points: number | null;
  position: number | null;
}

export interface PublicBoards {
  main: MainRow[];
  fun: FunRow[];
}

// One player's private standing, kept to tell what changes next time.
export interface Standing {
  position: number;
  rounds: number;
  points: number; // the Points Race total
  best: number;   // Best Round
}

export interface Move {
  at: string;
  first: boolean;        // their first round on the board
  from: number | null;   // place before; null if they weren't on the board
  to: number;
  passed: (BoardPerson & { position: number })[];
  pointsFrom: number;
  pointsTo: number;
  rounds: number;
  best: number;
  badges: BadgeId[];     // earned since the player last looked
}

export interface Progress {
  badges?: Partial<Record<BadgeId, string>>; // when each was earned
  move?: Move | null;
  seenAt?: string;       // the move the player has already watched
}

export interface BoardResult {
  boards: PublicBoards;
  standings: Record<string, Standing>;
  progress: Map<string, Progress>; // only players whose progress changed
}

function person(userId: string, p: BoardPlayer | undefined): BoardPerson {
  return {
    userId,
    name: p?.name || 'Unknown player',
    golfClub: p?.golfClub || '',
    ...(p?.avatarUrl ? { avatarUrl: p.avatarUrl } : {}),
  };
}

export function buildBoards(input: {
  rounds: BoardRound[];                    // every approved round, any event
  players: Map<string, BoardPlayer>;
  courses: Map<string, CourseLike>;
  week: RankingWeek;
  previous: Record<string, Standing>;      // {} at the start of an event
  progress: Map<string, Progress>;
  now: string;
}): BoardResult {
  const { players, courses, week, previous, now } = input;
  const active = (uid: string) => players.has(uid) && players.get(uid)!.status !== 'suspended';

  const scored = input.rounds.flatMap((round) => {
    const course = courses.get(round.courseId);
    const score: ScoredRound | null = round.status === 'approved' && course && active(round.userId)
      ? scoreRound({ ...round, course })
      : null;
    return score ? [{ round, points: score.total }] : [];
  });

  // --- The two boards
  const ranking = buildRanking({
    rounds: input.rounds.filter((r) => active(r.userId)), players, courses, week, verifiedOnly: false,
  });
  const totals = new Map<string, { rounds: number; points: number }>();
  for (const { round, points } of scored) {
    if (!inWeek(round.datePlayed, week)) continue;
    const t = totals.get(round.userId) ?? { rounds: 0, points: 0 };
    totals.set(round.userId, { rounds: t.rounds + 1, points: t.points + points });
  }

  const main: MainRow[] = ranking.rows.map((r) => ({
    ...person(r.userId, players.get(r.userId)), position: r.position, verified: r.verified,
  }));
  const shown = [...totals].filter(([, t]) => t.rounds >= FUN_POINTS_FROM_ROUND);
  const fun: FunRow[] = [...totals].map(([userId, t]) => {
    const open = t.rounds >= FUN_POINTS_FROM_ROUND;
    return {
      ...person(userId, players.get(userId)),
      rounds: t.rounds,
      points: open ? t.points : null,
      position: open ? 1 + shown.filter(([, other]) => other.points > t.points).length : null,
    };
  }).sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || a.name.localeCompare(b.name));

  const standings: Record<string, Standing> = {};
  for (const r of ranking.rows) {
    standings[r.userId] = { position: r.position, best: r.points, ...totals.get(r.userId)! };
  }

  // --- Badges and moves
  const byUser = new Map<string, { round: BoardRound; points: number }[]>();
  for (const s of scored) byUser.set(s.round.userId, [...(byUser.get(s.round.userId) ?? []), s]);
  const approved = input.rounds.filter((r) => r.status === 'approved' && active(r.userId));

  const progress = new Map<string, Progress>();
  for (const [userId, player] of players) {
    if (!active(userId)) continue;
    const old = input.progress.get(userId) ?? {};
    const standing = standings[userId];
    const before = previous[userId];

    const earned = earnedBadges({
      approved: approved.filter((r) => r.userId === userId),
      scored: byUser.get(userId) ?? [],
      markedForOthers: !!player.cdhNumber && approved.some((r) => r.userId !== userId && r.markerCdh === player.cdhNumber),
      position: standing?.position ?? null,
      hadTop10: !!old.badges?.top10,
    });
    const badges: Partial<Record<BadgeId, string>> = {};
    for (const id of earned) badges[id] = old.badges?.[id] ?? now;
    const fresh = earned.filter((id) => !old.badges?.[id]);
    const badgesChanged = fresh.length > 0 || Object.keys(old.badges ?? {}).some((id) => !earned.includes(id as BadgeId));

    // A move is told when more of the player's rounds count than before. If
    // they haven't watched the last one, the two become one. If fewer count (an
    // approved round was rejected after all), an unwatched move is withdrawn.
    const waiting = old.move && old.move.at !== old.seenAt ? old.move : null;
    const unseen = before ? waiting : null; // one from an earlier event is over
    const withdrawn = !!waiting && (standing?.rounds ?? 0) < (before?.rounds ?? 0);
    let move: Move | null = null;
    if (standing && standing.rounds > (before?.rounds ?? 0)) {
      const passed = main
        .filter((other) => other.userId !== userId && other.position > standing.position)
        .filter((other) => {
          const was = previous[other.userId];
          const passedBefore = unseen?.passed.some((p) => p.userId === other.userId);
          return passedBefore || (was && (!before || was.position < before.position));
        });
      const from = unseen ? unseen.from : before?.position ?? null;
      move = {
        at: now,
        first: unseen ? unseen.first : !before,
        from,
        to: standing.position,
        passed: passed.slice(0, MAX_PASSED).map(({ verified, ...p }) => p),
        pointsFrom: unseen ? unseen.pointsFrom : before?.points ?? 0,
        pointsTo: standing.points,
        rounds: standing.rounds,
        best: standing.best,
        badges: [...new Set([...(unseen?.badges ?? []), ...fresh])].filter((id) => earned.includes(id)),
      };
    }
    if (move || withdrawn || badgesChanged) progress.set(userId, { badges, ...(move || withdrawn ? { move } : {}) });
  }

  return { boards: { main, fun }, standings, progress };
}
