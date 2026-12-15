// Team scoring. Self-contained and copied byte-for-byte (apart from this
// header) from api/_lib/teamScoring.ts, because the /api functions can't import
// from src/. test/teamScoring.test.ts checks the two agree. See CONTEXT.md:
// Team, Team Format, Texas Scramble, Playing Handicap, Countback, Net Score.

export type LobbyFormat = 'individual' | 'scramble';

export const TEAM_FORMATS: Record<Exclude<LobbyFormat, 'individual'>, { label: string; minSize: number; maxSize: number }> = {
  scramble: { label: 'Texas Scramble', minSize: 2, maxSize: 4 },
};

export function isTeamFormat(format: unknown): format is Exclude<LobbyFormat, 'individual'> {
  return typeof format === 'string' && format in TEAM_FORMATS;
}

// World Handicap System allowances for a Texas Scramble, by team size: the
// lowest handicap takes the first share, the next lowest the second, etc.
export const SCRAMBLE_ALLOWANCES: Record<number, number[]> = {
  2: [0.35, 0.15],
  3: [0.30, 0.20, 0.10],
  4: [0.25, 0.20, 0.15, 0.10],
};

// The team's Playing Handicap: allowances applied to the members' handicaps
// (each profile handicap is used as a course handicap), halved for 9 holes,
// rounded to a whole number. null if the team size has no allowance.
export function scramblePlayingHandicap(handicaps: number[], holes: 9 | 18): number | null {
  const shares = SCRAMBLE_ALLOWANCES[handicaps.length];
  if (!shares) return null;
  const sorted = [...handicaps].sort((a, b) => a - b);
  const full = sorted.reduce((sum, h, i) => sum + h * shares[i], 0);
  return Math.round(full * (holes / 18));
}

export type TeamStatus = 'finished' | 'playing' | 'dnf' | 'not_started' | 'unable';

export interface TeamTally {
  teamId: string;
  name: string;
  memberNames: string[];
  strokes: Record<string, number>; // hole -> strokes, the team's one score per hole
  pars: number[];                  // the Team Course's par for each of the lobby's holes
  playingHandicap: number;
  unable?: boolean;                // too few players with a credit at Start
  courseName?: string;
}

export interface TeamStandingRow {
  teamId: string;
  name: string;
  memberNames: string[];
  total: number;        // gross strokes over holes played
  holesPlayed: number;
  toPar: number;        // gross, to par
  playingHandicap: number;
  netToPar: number;     // to par after the handicap (pro rata while live)
  position: number | null;
  status: TeamStatus;
  countback?: boolean;  // this place was decided by countback
  courseName?: string;
  coursePar?: number;
}

function holeScores(strokes: Record<string, number>, holes: number): Map<number, number> {
  const out = new Map<number, number>();
  for (const key of Object.keys(strokes || {})) {
    const hole = parseInt(key, 10);
    const value = strokes[key];
    if (!Number.isInteger(hole) || hole < 1 || hole > holes) continue;
    if (!Number.isInteger(value) || value < 1 || value > 15) continue;
    out.set(hole, value);
  }
  return out;
}

// Ranked team standings. basis 'net' (how team lobbies are won) or 'gross'.
// Live: everyone who has started, net pro rata for holes played, ties
// shared. Final: only teams that completed every hole are placed; ties are
// broken by countback (last 9, 6, 3, 1 holes; for a 9-hole round 6, 3, 1),
// and stay shared only if every stretch is level.
export function rankTeams(tallies: TeamTally[], holes: 9 | 18, mode: 'live' | 'final', basis: 'net' | 'gross'): TeamStandingRow[] {
  const rows = tallies.map((t) => {
    const scores = holeScores(t.strokes, holes);
    let total = 0;
    let parPlayed = 0;
    for (const [hole, value] of scores) {
      total += value;
      parPlayed += t.pars[hole - 1] ?? 4;
    }
    const holesPlayed = scores.size;
    const toPar = total - parPlayed;
    const handicapSoFar = mode === 'final' ? t.playingHandicap : Math.round((t.playingHandicap * holesPlayed) / holes);
    const status: TeamStatus = t.unable ? 'unable'
      : holesPlayed === 0 ? 'not_started'
      : holesPlayed >= holes ? 'finished'
      : mode === 'final' ? 'dnf' : 'playing';
    return {
      tally: t,
      scores,
      row: {
        teamId: t.teamId,
        name: t.name,
        memberNames: t.memberNames,
        total,
        holesPlayed,
        toPar,
        playingHandicap: t.playingHandicap,
        netToPar: toPar - handicapSoFar,
        position: null as number | null,
        status,
        ...(t.courseName ? { courseName: t.courseName, coursePar: t.pars.reduce((a, b) => a + b, 0) } : {}),
      } as TeamStandingRow,
    };
  });

  const score = (r: TeamStandingRow) => (basis === 'net' ? r.netToPar : r.toPar);
  // Lower is better at each stretch; to par, so teams on different courses compare fairly.
  const stretches = holes === 18 ? [9, 6, 3, 1] : [6, 3, 1];
  const countbackKey = (entry: (typeof rows)[number]): number[] => stretches.map((n) => {
    let toPar = 0;
    for (let hole = holes - n + 1; hole <= holes; hole++) {
      toPar += (entry.scores.get(hole) ?? 0) - (entry.tally.pars[hole - 1] ?? 4);
    }
    return basis === 'net' ? toPar - (entry.tally.playingHandicap * n) / holes : toPar;
  });
  const compareCountback = (a: (typeof rows)[number], b: (typeof rows)[number]) => {
    const ka = countbackKey(a), kb = countbackKey(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    return 0;
  };

  const placed = rows
    .filter((e) => e.row.status === 'finished' || e.row.status === 'playing')
    .sort((a, b) => score(a.row) - score(b.row)
      || (mode === 'final' ? compareCountback(a, b) : 0)
      || a.row.name.localeCompare(b.row.name));

  placed.forEach((entry, i) => {
    const prev = placed[i - 1];
    const level = prev && score(prev.row) === score(entry.row);
    const sharedByCountback = level && mode === 'final' && compareCountback(prev, entry) === 0;
    if (level && (mode === 'live' || sharedByCountback)) {
      entry.row.position = prev.row.position;
    } else {
      entry.row.position = i + 1;
      if (level) {
        entry.row.countback = true;
        prev.row.countback = true;
      }
    }
  });

  const rest = (status: TeamStatus) => rows
    .filter((e) => e.row.status === status)
    .sort((a, b) => b.row.holesPlayed - a.row.holesPlayed || a.row.name.localeCompare(b.row.name))
    .map((e) => e.row);

  return [...placed.map((e) => e.row), ...rest('dnf'), ...rest('not_started'), ...rest('unable')];
}
