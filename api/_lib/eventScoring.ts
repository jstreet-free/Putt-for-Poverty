// Mirror of src/lib/eventScoring.ts. Duplicated (not imported) because the
// /api functions are bundled separately from the Vite client. Keep the two
// files identical below this header (apart from the '.js' on imports):
// test/eventScoring.test.ts checks they match.

// Event Week scoring: net Stableford from the player's Tee (CONTEXT.md:
// Course Handicap, Playing Handicap, Stroke Index, Stableford Points,
// Countback, Best Round, Ranking). Points are always worked out from the
// round and its course, never stored, so a course checked later scores its
// rounds with no extra step.

import { CourseLike, TeeData, TeeKey, sum, teePars, teeReady } from './tees.js';

// World Handicap System allowance for individual Stableford.
export const PLAYING_ALLOWANCE = 0.95;

// Handicap index x Slope / 113 + (Course Rating - par), to the nearest whole
// number (.5 rounds up).
export function courseHandicap(handicapIndex: number, tee: Pick<TeeData, 'slope' | 'courseRating'>, pars: number[]): number {
  return Math.round(handicapIndex * tee.slope / 113 + (tee.courseRating - sum(pars)));
}

// The strokes a player actually receives: 95% of the Course Handicap.
// Worked in whole numbers so 9.5 is exactly 9.5 and rounds up to 10.
export function playingHandicap(courseHcp: number): number {
  return Math.round((courseHcp * 95) / 100);
}

// Strokes received on each hole. They fall on the hardest holes first (Stroke
// Index 1 upwards), a second round of them once past 18, and so on. A plus
// handicap gives strokes back, starting on the easiest hole.
export function strokesReceived(playingHcp: number, strokeIndex: number[]): number[] {
  const holes = strokeIndex.length;
  if (playingHcp >= 0) {
    const everyHole = Math.floor(playingHcp / holes);
    const extra = playingHcp % holes;
    return strokeIndex.map((si) => everyHole + (si <= extra ? 1 : 0));
  }
  const giveBack = -playingHcp;
  const everyHole = Math.floor(giveBack / holes);
  const extra = giveBack % holes;
  return strokeIndex.map((si) => {
    const given = everyHole + (si > holes - extra ? 1 : 0);
    return given === 0 ? 0 : -given; // never -0
  });
}

// Points on each hole: 2 for a net par, one more for each stroke under, one
// fewer for each stroke over, never below 0. A hole with no score (picked up,
// entered as null or 0) scores 0.
export function stablefordPoints(strokes: (number | null)[], pars: number[], received: number[]): number[] {
  return pars.map((par, i) => {
    const s = strokes[i];
    if (!s || s < 1) return 0;
    return Math.max(0, 2 + par + received[i] - s);
  });
}

export interface ScoredRound {
  courseHandicap: number;
  playingHandicap: number;
  received: number[];
  points: number[];
  total: number;
}

// A whole round's score, or null when it can't be scored: the course hasn't
// been checked, the Tee played isn't complete, or the card isn't 18 holes.
export function scoreRound(input: {
  strokes: (number | null)[];
  handicapIndex: number;
  handicapOverride?: number | null;
  course: CourseLike;
  tee: TeeKey;
}): ScoredRound | null {
  const { course, tee: key, strokes } = input;
  if (!teeReady(course, key)) return null;
  const tee = course.tees?.[key];
  if (!tee || strokes.length !== course.holes) return null;

  const pars = teePars(course, key);
  const index = typeof input.handicapOverride === 'number' ? input.handicapOverride : input.handicapIndex;
  const ch = courseHandicap(index, tee, pars);
  const ph = playingHandicap(ch);
  const received = strokesReceived(ph, tee.strokeIndex);
  const points = stablefordPoints(strokes, pars, received);
  return { courseHandicap: ch, playingHandicap: ph, received, points, total: sum(points) };
}

// What decides between two cards: the total, then the last 9, 6 and 3
// holes and the last hole. Stableford points already carry the handicap,
// so no share of it is taken off each stretch.
export function countbackKey(points: number[]): number[] {
  const last = (n: number) => sum(points.slice(-n));
  return [sum(points), last(9), last(6), last(3), last(1)];
}

// Negative when a beats b.
export function compareCards(a: number[], b: number[]): number {
  const ka = countbackKey(a), kb = countbackKey(b);
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] !== kb[i]) return kb[i] - ka[i];
  }
  return 0;
}

export function bestRound<T extends { points: number[] }>(rounds: T[]): T | null {
  return rounds.reduce<T | null>((best, r) => (best === null || compareCards(r.points, best.points) < 0 ? r : best), null);
}

export type Ranked<T> = T & { position: number; countback: boolean };

// Players in order of their Best Round. A tie on points is split by
// countback (countback: true on both); identical cards share a place, and
// the places after them are skipped (1, 1, 3).
export function rankPlayers<T extends { points: number[] }>(entries: T[]): Ranked<T>[] {
  const sorted = [...entries].sort((a, b) => compareCards(a.points, b.points));
  return sorted.map((entry, i) => {
    const position = 1 + sorted.filter((other) => compareCards(other.points, entry.points) < 0).length;
    const total = sum(entry.points);
    const countback = sorted.some((other, j) => j !== i && sum(other.points) === total && compareCards(other.points, entry.points) !== 0);
    return { ...entry, position, countback };
  });
}
