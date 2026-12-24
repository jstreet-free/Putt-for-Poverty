import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pinOffset, playedAt, roundPins, roundsToShow, topRound } from '../src/lib/roundsMap';

const at = { lat: 52.5, lng: -1.9 };
const r = (id: string, userId: string, status: string, over: any = {}): any => ({
  round: { id, userId, playerName: userId, courseId: 'c', courseName: 'C', status, submittedAt: id, ...over.round },
  course: 'course' in over ? over.course : { name: 'C', ...at },
});

test('a round sits at its course, else at the check-in, else nowhere', () => {
  const checkIn = { id: 'x', lat: 51, lng: 0, at: '' };
  assert.deepEqual(playedAt(r('1', 'a', 'submitted', { round: { checkIn } })), { ...at, from: 'course' });
  assert.deepEqual(playedAt(r('1', 'a', 'submitted', { round: { checkIn }, course: { name: 'C' } })), { lat: 51, lng: 0, from: 'checkIn' });
  assert.equal(playedAt(r('1', 'a', 'submitted', { course: undefined })), null);
});

const scored = (...points: number[]) => ({ scored: { total: points.reduce((a, b) => a + b, 0), points: [...Array(18 - points.length).fill(0), ...points] } });
const s = (id: string, userId: string, status: string, ...points: number[]) => ({ ...r(id, userId, status), ...scored(...points) });
const ids = (list: any[]) => list.map((x) => x.round.id);

test('one round stands for each player: the best approved one', () => {
  const rounds = [s('1', 'a', 'approved', 3, 1), s('2', 'a', 'approved', 4, 4), s('3', 'a', 'submitted', 9, 9), r('4', 'b', 'rejected')];
  assert.deepEqual(ids(roundsToShow(rounds, new Set())), ['2', '4']);
});

test('a tie goes to countback, as in the Ranking', () => {
  assert.equal(topRound([s('1', 'a', 'approved', 4, 2), s('2', 'a', 'approved', 2, 4)])!.round.id, '2');
});

test('without an approved round, the best waiting one, or the newest if none has points', () => {
  assert.equal(topRound([s('1', 'a', 'submitted', 5), s('2', 'a', 'submitted', 2), s('3', 'a', 'rejected', 9)])!.round.id, '1');
  assert.equal(topRound([r('1', 'a', 'submitted'), r('2', 'a', 'submitted'), r('3', 'a', 'rejected')])!.round.id, '2');
  assert.equal(topRound([]), null);
});

test('pinned rounds and the one being looked at show beside the best', () => {
  const rounds = [s('1', 'a', 'approved', 1), s('2', 'a', 'approved', 2), s('3', 'a', 'approved', 9), s('4', 'b', 'approved', 1)];
  assert.deepEqual(ids(roundsToShow(rounds, new Set(['1']))), ['1', '3', '4']);
  assert.deepEqual(ids(roundsToShow(rounds, new Set(['1']), '2')), ['1', '2', '3', '4']);
  assert.deepEqual(ids(roundsToShow(rounds, new Set(['3', 'gone']))), ['3', '4']); // pinned and best: once
});

test('rounds at one course share the spot; one without a place is listed apart', () => {
  const { pins, unplaced } = roundPins([r('2', 'a', 'approved'), r('1', 'b', 'approved'), r('5', 'd', 'submitted', { course: { name: 'C' } })]);
  assert.deepEqual(pins.map((p) => [p.reviewed.round.id, p.slot, p.slots]), [['2', 1, 2], ['1', 0, 2]]);
  assert.deepEqual(ids(unplaced), ['5']);
});

test('players at one course get their own spot on screen', () => {
  assert.deepEqual(pinOffset(0, 1), [0, 0]);
  for (const n of [2, 5, 8, 20]) {
    const spots = Array.from({ length: n }, (_, i) => pinOffset(i, n));
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) {
      assert.ok(Math.hypot(spots[i][0] - spots[j][0], spots[i][1] - spots[j][1]) >= 44, `${n}: ${i} covers ${j}`);
    }
  }
});
