import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildRanking, ResultPlayer, ResultRound } from '../api/_lib/results';

const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const SI = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 2, 16, 12, 4, 14, 18, 6, 10];
const TEES = { men: { strokeIndex: SI, slope: 113, courseRating: 72 }, women: { strokeIndex: SI, slope: 113, courseRating: 72 } };
const COURSES = new Map([
  ['ready', { holes: 18, pars: PARS, checked: true, tees: TEES }],
  ['unchecked', { holes: 18, pars: PARS, checked: false, tees: TEES }],
]);

// With slope 113 and rating = par, index 19 is a playing handicap of 18
// (95% of 19, rounded), so a bogey on every hole is 36 points.
// `under` holes played one better add a point each.
const card = (under = 0) => PARS.map((p, i) => (i < under ? p : p + 1));

const PROFILE = {
  golfClub: 'Club', clubPostcode: 'B76 9PR', gender: 'male', handicap: 18,
  cdhNumber: '1000000001', membershipProofUrl: 'https://x.test/p.png',
};
const player = (name: string, verified = true): ResultPlayer => ({
  ...PROFILE, name, ...(verified ? { verification: { status: 'verified' } } : {}),
});

const WEEK = { startDay: '2027-07-01', endDay: '2027-07-07' };

let n = 0;
const round = (userId: string, over: Partial<ResultRound> = {}): ResultRound => ({
  id: `r${++n}`, userId, courseId: 'ready', datePlayed: '2027-07-03', tee: 'men', strokes: card(), handicapIndex: 19, status: 'approved', ...over,
});

test('the client and server copies of the ranking are identical', () => {
  const body = (path: string) => {
    const text = fs.readFileSync(path, 'utf8').replace(/\.js'/g, "'");
    return text.slice(text.indexOf('// The Ranking and the Published Results'));
  };
  assert.equal(body('src/lib/results.ts'), body('api/_lib/results.ts'));
});

test('each player is ranked on their best approved round', () => {
  const players = new Map([['a', player('Ann')], ['b', player('Bob')]]);
  const best = round('a', { strokes: card(4) }); // 40
  const { rows } = buildRanking({
    rounds: [round('a', { strokes: card(1) }), best, round('b', { strokes: card(2) })],
    players, courses: COURSES, week: WEEK, verifiedOnly: true,
  });
  assert.deepEqual(rows.map((r) => [r.name, r.position, r.points]), [['Ann', 1, 40], ['Bob', 2, 38]]);
  assert.equal(rows[0].bestRoundId, best.id);
});

test('rounds waiting for a check or rejected do not count', () => {
  const players = new Map([['a', player('Ann')]]);
  const { rows } = buildRanking({
    rounds: [
      round('a', { strokes: card(9), status: 'submitted' }),
      round('a', { strokes: card(8), status: 'rejected' }),
      round('a', { strokes: card(0) }),
    ],
    players, courses: COURSES, week: WEEK, verifiedOnly: true,
  });
  assert.equal(rows[0].points, 36);
});

test('a round on a course that is not ready does not count', () => {
  const players = new Map([['a', player('Ann')]]);
  const { rows } = buildRanking({ rounds: [round('a', { courseId: 'unchecked' })], players, courses: COURSES, week: WEEK, verifiedOnly: true });
  assert.deepEqual(rows, []);
});

test('unverified players are left out of the published results, and listed', () => {
  const players = new Map([['a', player('Ann')], ['u', player('Una', false)]]);
  const rounds = [round('a'), round('u', { strokes: card(5) })];
  const published = buildRanking({ rounds, players, courses: COURSES, week: WEEK, verifiedOnly: true });
  assert.deepEqual(published.rows.map((r) => r.name), ['Ann']);
  assert.deepEqual(published.unverified, ['u']);

  const admin = buildRanking({ rounds, players, courses: COURSES, week: WEEK, verifiedOnly: false });
  assert.deepEqual(admin.rows.map((r) => [r.name, r.verified]), [['Una', false], ['Ann', true]]);
});

test('an admin\'s handicap override is used', () => {
  const players = new Map([['a', player('Ann')]]);
  const { rows } = buildRanking({ rounds: [round('a', { handicapOverride: 0 })], players, courses: COURSES, week: WEEK, verifiedOnly: true });
  assert.equal(rows[0].points, 18); // bogey everywhere off scratch: 1 point a hole
});

test('identical cards share a place and are listed alphabetically', () => {
  const players = new Map([['z', player('Zed')], ['a', player('Ann')], ['m', player('Max')]]);
  const { rows } = buildRanking({
    rounds: [round('z', { strokes: card(2) }), round('a', { strokes: card(2) }), round('m')],
    players, courses: COURSES, week: WEEK, verifiedOnly: true,
  });
  assert.deepEqual(rows.map((r) => [r.name, r.position]), [['Ann', 1], ['Zed', 1], ['Max', 3]]);
});

test('rounds from another event do not count, and the last days do', () => {
  const players = new Map([['a', player('Ann')]]);
  const rank = (datePlayed: string) => buildRanking({
    rounds: [round('a', { datePlayed })], players, courses: COURSES, week: WEEK, verifiedOnly: true,
  }).rows.length;
  assert.deepEqual(['2027-06-30', '2027-07-01', '2027-07-07', '2027-07-08'].map(rank), [0, 1, 1, 0]);
});

test('a round sent back for a fix does not count', () => {
  const players = new Map([['a', player('Ann')]]);
  const { rows } = buildRanking({ rounds: [round('a', { status: 'needs_fix' })], players, courses: COURSES, week: WEEK, verifiedOnly: false });
  assert.deepEqual(rows, []);
});

test('a suspended player is in no ranking', () => {
  const players = new Map([['a', { ...player('Ann'), status: 'suspended' }]]);
  const { rows } = buildRanking({ rounds: [round('a')], players, courses: COURSES, week: WEEK, verifiedOnly: false });
  assert.deepEqual(rows, []);
});

test('a round counts once its own tees are ready, even if the others are missing', () => {
  const courses = new Map([['ready', { holes: 18, pars: PARS, checked: true, tees: { men: TEES.men } }]]);
  const players = new Map([['a', player('Ann')], ['b', player('Bea')]]);
  const { rows } = buildRanking({ rounds: [round('a'), round('b', { tee: 'women' })], players, courses, week: WEEK, verifiedOnly: false });
  assert.deepEqual(rows.map((r) => r.name), ['Ann']);
});
