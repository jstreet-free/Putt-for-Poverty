import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BoardPlayer, BoardRound, Progress, Standing, buildBoards } from '../api/_lib/leaderboard';
import { pointsToNext } from '../src/lib/board';

const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const SI = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 2, 16, 12, 4, 14, 18, 6, 10];
const TEE = { strokeIndex: SI, slope: 113, courseRating: 72 };
const course = () => ({ holes: 18, pars: PARS, checked: true, tees: { men: TEE, women: TEE } });
const COURSES = new Map([['c1', course()], ['c2', course()], ['c3', course()]]);
const WEEK = { startDay: '2027-07-01', endDay: '2027-07-07' };

// Bogey golf is 36 points (see results.test.ts); each of `under` adds one.
const card = (points: number) => PARS.map((p, i) => (points >= 36 ? (i < points - 36 ? p : p + 1) : (i < 36 - points ? p + 2 : p + 1)));
let n = 0;
const round = (userId: string, points: number, over: Partial<BoardRound> = {}): BoardRound => ({
  id: `r${++n}`, userId, courseId: 'c1', datePlayed: '2027-07-02', submittedAt: `2027-07-02T10:00:${String(n).padStart(2, '0')}Z`,
  tee: 'men', strokes: card(points), handicapIndex: 19, status: 'approved', ...over,
});
const people = (...ids: string[]) => new Map<string, BoardPlayer>(ids.map((id) => [id, { name: id.toUpperCase(), golfClub: 'Club', cdhNumber: `cdh-${id}` }]));
const build = (rounds: BoardRound[], players: Map<string, BoardPlayer>, previous: Record<string, Standing> = {}, progress = new Map<string, Progress>(), now = 'T1') =>
  buildBoards({ rounds, players, courses: COURSES, week: WEEK, previous, progress, now });

test('the client and server copies of the badges are identical', () => {
  const body = (path: string) => { const t = fs.readFileSync(path, 'utf8'); return t.slice(t.indexOf('// Badges (CONTEXT.md)')); };
  assert.equal(body('src/lib/badges.ts'), body('api/_lib/badges.ts'));
});

test('the main board carries places and no points at all', () => {
  const { boards } = build([round('a', 40), round('b', 38)], people('a', 'b'));
  assert.deepEqual(boards.main.map((r) => [r.userId, r.position]), [['a', 1], ['b', 2]]);
  assert.deepEqual(Object.keys(boards.main[0]).sort(), ['golfClub', 'name', 'position', 'userId', 'verified']);
});

test('the Points Race adds rounds up, and hides points and place until the second round', () => {
  const { boards } = build([round('a', 40), round('b', 30), round('b', 32)], people('a', 'b'));
  assert.deepEqual(boards.fun.map((r) => [r.userId, r.rounds, r.points, r.position]), [['b', 2, 62, 1], ['a', 1, null, null]]);
  assert.ok(!JSON.stringify(boards).includes('40')); // a's best score isn't anywhere public
});

test('rounds not approved, from another week, or by suspended or deleted players stay off', () => {
  const players = people('a', 'b', 's');
  players.get('s')!.status = 'suspended';
  const { boards } = build([
    round('a', 40, { status: 'submitted' }), round('a', 40, { status: 'needs_fix' }), round('b', 40, { datePlayed: '2027-06-01' }),
    round('s', 50), round('gone', 50),
  ], players);
  assert.deepEqual(boards, { main: [], fun: [] });
});

test('a move says who was passed, from which place to which', () => {
  const players = people('a', 'b', 'c', 'd');
  const old = [round('a', 41), round('b', 40), round('c', 39), round('d', 36)];
  const first = build(old, players);
  const second = build([...old, round("d", 42)], players, first.standings, new Map(), 'T2');
  const move = second.progress.get('d')!.move!;
  assert.deepEqual([move.from, move.to, move.first], [4, 1, false]);
  assert.deepEqual(move.passed.map((p) => [p.userId, p.position]), [['a', 2], ['b', 3], ['c', 4]]);
  assert.deepEqual([move.pointsFrom, move.pointsTo, move.rounds, move.best], [36, 78, 2, 42]);
  assert.ok(!('points' in move.passed[0]));
  assert.equal(second.progress.get('a')?.move, undefined); // being passed isn't a move
});

test('a round that changes no place still shows the Points Race total climbing', () => {
  const players = people('a', 'b');
  const old = [round('a', 41), round('b', 38)];
  const first = build(old, players);
  const { progress } = build([...old, round('b', 30)], players, first.standings, new Map(), 'T2');
  const move = progress.get('b')!.move!;
  assert.deepEqual([move.from, move.to, move.passed.length, move.pointsFrom, move.pointsTo], [2, 2, 0, 38, 68]);
});

test('a first round passes everyone already below it', () => {
  const players = people('a', 'b', 'c');
  const old = [round('a', 41), round('b', 36)];
  const { progress } = build([...old, round('c', 39)], players, build(old, players).standings, new Map(), 'T2');
  const move = progress.get('c')!.move!;
  assert.deepEqual([move.first, move.from, move.to, move.passed.map((p) => p.userId)], [true, null, 2, ['b']]);
});

test('two moves not watched yet become one; a watched one starts again', () => {
  const players = people('a', 'b', 'c');
  const r1 = [round('a', 41), round('b', 39), round('c', 36)];
  const s1 = build(r1, players);
  const r2 = [...r1, round('c', 40)];
  const s2 = build(r2, players, s1.standings, new Map([['c', { move: null }]]), 'T2');
  const r3 = [...r2, round('c', 42)];
  const saved = s2.progress.get('c')!;
  const joined = build(r3, players, s2.standings, new Map([['c', saved]]), 'T3').progress.get('c')!.move!;
  assert.deepEqual([joined.from, joined.to, joined.passed.map((p) => p.userId), joined.pointsFrom], [3, 1, ['a', 'b'], 36]);
  const watched = build(r3, players, s2.standings, new Map([['c', { ...saved, seenAt: 'T2' }]]), 'T3').progress.get('c')!.move!;
  assert.deepEqual([watched.from, watched.to, watched.passed.map((p) => p.userId)], [2, 1, ['a']]);
});

test('an unwatched move is withdrawn when its round is rejected after all', () => {
  const players = people('a', 'b');
  const bad = round('b', 42);
  const s1 = build([round('a', 41), bad], players);
  const after = build([round('a', 41)], players, s1.standings, new Map([['b', s1.progress.get('b')!]]), 'T2');
  assert.equal(after.progress.get('b')!.move, null);
  assert.deepEqual(after.progress.get('b')!.badges, {});
});

test('nothing changes, nothing is written', () => {
  const players = people('a');
  const rounds = [round('a', 40)];
  const s1 = build(rounds, players);
  assert.equal(build(rounds, players, s1.standings, s1.progress, 'T2').progress.size, 0);
});

test('badges: earned from approved rounds, kept across events', () => {
  const players = people('a', 'm');
  const earlier = { datePlayed: '2026-12-24' };
  const { progress } = build([
    round('a', 30, { ...earlier, courseId: 'c1' }), round('a', 35, { ...earlier, courseId: 'c2' }), round('a', 38, { courseId: 'c3', markerCdh: 'cdh-m' }),
  ], players, {}, new Map([['a', { badges: { 'first-round': 'T0' } }]]), 'T9');
  const badges = progress.get('a')!.badges!;
  assert.deepEqual(Object.keys(badges).sort(), ['courses-3', 'first-round', 'personal-best', 'points-36', 'rounds-3', 'top10']);
  assert.equal(badges['first-round'], 'T0');
  assert.deepEqual(Object.keys(progress.get('m')!.badges!), ['marker']);
  assert.ok(!progress.get('a')!.move!.badges.includes('first-round')); // already had it
});

test('points to pass the next player on the Points Race', () => {
  const fun = [
    { userId: 'a', name: 'A', golfClub: '', rounds: 3, points: 100, position: 1 },
    { userId: 'b', name: 'B', golfClub: '', rounds: 2, points: 70, position: 2 },
    { userId: 'x', name: 'X', golfClub: '', rounds: 1, points: null, position: null },
  ];
  assert.deepEqual(pointsToNext(fun, 'me', 66), { points: 5, name: 'B' });
  assert.deepEqual(pointsToNext(fun, 'me', 70), { points: 1, name: 'B' });
  assert.equal(pointsToNext(fun, 'a', 100), null);
});
