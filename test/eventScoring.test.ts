import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  PLAYING_ALLOWANCE, courseHandicap, playingHandicap, strokesReceived, stablefordPoints,
  scoreRound, countbackKey, bestRound, rankPlayers,
} from '../api/_lib/eventScoring';

const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5]; // par 72
const SI = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 2, 16, 12, 4, 14, 18, 6, 10];
const MEN = { strokeIndex: SI, slope: 128, courseRating: 70.4 };
const WOMEN = { pars: PARS.map((p, i) => (i === 0 ? 5 : p)), strokeIndex: SI, slope: 131, courseRating: 74.1 };
const COURSE = { holes: 18, pars: PARS, checked: true, tees: { men: MEN, women: WOMEN } };

const holes = (fn: (i: number) => number) => Array.from({ length: 18 }, (_, i) => fn(i));

test('the client and server copies of the scoring rules are identical', () => {
  const body = (path: string) => {
    const text = fs.readFileSync(path, 'utf8').replace(/\.js'/g, "'");
    return text.slice(text.indexOf('// Event Week scoring'));
  };
  assert.equal(body('src/lib/eventScoring.ts'), body('api/_lib/eventScoring.ts'));
});

// --- Handicaps ---

test('course handicap: index x slope / 113 + (course rating - par), rounded', () => {
  // 18.4 x 128 / 113 = 20.84; + (70.4 - 72) = 19.24
  assert.equal(courseHandicap(18.4, MEN, PARS), 19);
  // 54 x 155 / 113 = 74.07; + (74 - 72) = 76.07
  assert.equal(courseHandicap(54, { ...MEN, slope: 155, courseRating: 74 }, PARS), 76);
});

test('course handicap uses the tee\'s own pars', () => {
  // women: par 73; 18.4 x 131 / 113 = 21.33; + (74.1 - 73) = 22.43
  assert.equal(courseHandicap(18.4, WOMEN, WOMEN.pars), 22);
});

test('a scratch golfer on a course rated under par gets a plus handicap', () => {
  assert.equal(courseHandicap(0, MEN, PARS), -2); // 70.4 - 72 = -1.6
});

test('playing handicap is 95% of the course handicap, rounded', () => {
  assert.equal(PLAYING_ALLOWANCE, 0.95);
  assert.equal(playingHandicap(19), 18);  // 18.05
  assert.equal(playingHandicap(10), 10);  // 9.5 rounds up
  assert.equal(playingHandicap(76), 72);  // 72.2
  assert.equal(playingHandicap(0), 0);
  assert.equal(playingHandicap(-2), -2);  // -1.9
});

test('strokes received: one on every hole up to 18', () => {
  assert.deepEqual(strokesReceived(18, SI), holes(() => 1));
  assert.deepEqual(strokesReceived(0, SI), holes(() => 0));
});

test('strokes received fall on the hardest holes first', () => {
  const got = strokesReceived(3, SI);
  assert.deepEqual(got, SI.map((si) => (si <= 3 ? 1 : 0)));
});

test('over 18, the extra strokes go on the hardest holes again', () => {
  assert.deepEqual(strokesReceived(20, SI), SI.map((si) => (si <= 2 ? 2 : 1)));
  assert.deepEqual(strokesReceived(72, SI), holes(() => 4));
});

test('a plus handicap gives strokes back on the easiest holes', () => {
  assert.deepEqual(strokesReceived(-2, SI), SI.map((si) => (si >= 17 ? -1 : 0)));
});

// --- Stableford ---

test('Stableford: 2 for a net par, one more per stroke under, one fewer per stroke over', () => {
  const pars = [4, 4, 4, 4, 4];
  const received = [1, 1, 1, 0, 0];
  assert.deepEqual(stablefordPoints([5, 4, 3, 4, 6], pars, received), [2, 3, 4, 2, 0]);
});

test('Stableford never goes below 0, and a picked-up hole scores 0', () => {
  assert.deepEqual(stablefordPoints([9, null, 0], [4, 4, 4], [1, 1, 1]), [0, 0, 0]);
});

// --- Whole rounds ---

test('a round on an Event-Ready course is scored from the player\'s tee', () => {
  const strokes = PARS.map((p) => p + 1); // bogey golf
  const scored = scoreRound({ strokes, handicapIndex: 18.4, course: COURSE, tee: 'men' })!;
  assert.equal(scored.courseHandicap, 19);
  assert.equal(scored.playingHandicap, 18);
  assert.deepEqual(scored.points, holes(() => 2)); // a stroke a hole: net par everywhere
  assert.equal(scored.total, 36);
});

test('women are scored against the red tee and its pars', () => {
  const strokes = WOMEN.pars.map((p) => p + 1);
  const scored = scoreRound({ strokes, handicapIndex: 18.4, course: COURSE, tee: 'women' })!;
  assert.equal(scored.courseHandicap, 22);
  assert.equal(scored.playingHandicap, 21); // 20.9
  // 21 strokes: 2 on SI 1-3, 1 elsewhere. Bogey everywhere = net par, +1 on SI 1-3.
  assert.equal(scored.total, 36 + 3);
});

test('an admin\'s handicap override replaces the player\'s index', () => {
  const strokes = PARS.map((p) => p + 1);
  const scored = scoreRound({ strokes, handicapIndex: 18.4, handicapOverride: 0, course: COURSE, tee: 'men' })!;
  assert.equal(scored.playingHandicap, -2);
});

test('a round on a course that is not Event-Ready gets no score', () => {
  const strokes = PARS.map((p) => p + 1);
  assert.equal(scoreRound({ strokes, handicapIndex: 18, course: { ...COURSE, checked: false }, tee: 'men' }), null);
  assert.equal(scoreRound({ strokes, handicapIndex: 18, course: { ...COURSE, tees: { men: MEN } }, tee: 'women' }), null);
});

test('a card without 18 holes gets no score', () => {
  assert.equal(scoreRound({ strokes: PARS.slice(0, 17), handicapIndex: 18, course: COURSE, tee: 'men' }), null);
});

// --- Countback, best round, ranking ---

const pointsWith = (total: number, back9: number, last6: number, last3: number, last1: number) => {
  // Build 18 holes whose stretches add up as asked (front 9 makes up the rest).
  const p = holes(() => 0);
  p[17] = last1;
  p[15] = last3 - last1;
  p[12] = last6 - last3;
  p[9] = back9 - last6;
  p[0] = total - back9;
  return p;
};

test('countback key: total, then last 9, 6, 3 and the last hole', () => {
  assert.deepEqual(countbackKey(pointsWith(36, 20, 14, 7, 3)), [36, 20, 14, 7, 3]);
});

test('the best round has the most points, then wins on countback', () => {
  const a = { id: 'a', points: pointsWith(36, 18, 12, 6, 2) };
  const b = { id: 'b', points: pointsWith(36, 19, 12, 6, 2) };
  const c = { id: 'c', points: pointsWith(34, 20, 14, 7, 3) };
  assert.equal(bestRound([a, b, c])!.id, 'b');
  assert.equal(bestRound([]), null);
});

test('ranking: more points first, ties on points split by countback', () => {
  const ranked = rankPlayers([
    { userId: 'low', points: pointsWith(30, 15, 10, 5, 2) },
    { userId: 'cb-loser', points: pointsWith(38, 18, 12, 6, 2) },
    { userId: 'top', points: pointsWith(40, 20, 14, 7, 3) },
    { userId: 'cb-winner', points: pointsWith(38, 19, 12, 6, 2) },
  ]);
  assert.deepEqual(ranked.map((r) => [r.userId, r.position, r.countback]), [
    ['top', 1, false],
    ['cb-winner', 2, true],
    ['cb-loser', 3, true],
    ['low', 4, false],
  ]);
});

test('ranking: identical cards share a place, and the next place is skipped', () => {
  const same = pointsWith(36, 18, 12, 6, 2);
  const ranked = rankPlayers([
    { userId: 'a', points: same },
    { userId: 'b', points: [...same] },
    { userId: 'c', points: pointsWith(30, 15, 10, 5, 2) },
  ]);
  assert.deepEqual(ranked.map((r) => r.position), [1, 1, 3]);
  assert.deepEqual(ranked.map((r) => r.countback), [false, false, false]);
});
