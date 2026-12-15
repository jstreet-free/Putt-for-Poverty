import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { rankTeams, scramblePlayingHandicap, TeamTally } from '../api/_lib/teamScoring';

const PAR18 = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4]; // 72
const card = (scores: number[]) => Object.fromEntries(scores.map((s, i) => [String(i + 1), s]));
const team = (teamId: string, scores: number[], playingHandicap = 0, extra: Partial<TeamTally> = {}): TeamTally => ({
  teamId, name: teamId, memberNames: [], strokes: card(scores), pars: PAR18, playingHandicap, ...extra,
});

test('the browser and server copies of team scoring are the same code', () => {
  const body = (path: string) => fs.readFileSync(path, 'utf8').split('\n').slice(3).join('\n');
  assert.equal(body('src/lib/teamScoring.ts'), body('api/_lib/teamScoring.ts'));
});

test('Texas Scramble allowances: 25/20/15/10 for four, lowest handicap first', () => {
  // 0.25*4 + 0.20*12 + 0.15*18 + 0.10*28 = 1 + 2.4 + 2.7 + 2.8 = 8.9 -> 9
  assert.equal(scramblePlayingHandicap([28, 4, 18, 12], 18), 9);
  assert.equal(scramblePlayingHandicap([10, 20, 30], 18), 10);   // 3 + 4 + 3
  assert.equal(scramblePlayingHandicap([10, 20], 18), 7);        // 3.5 + 3 = 6.5 -> 7
  assert.equal(scramblePlayingHandicap([10, 20], 9), 3);         // half of 6.5 = 3.25 -> 3
  assert.equal(scramblePlayingHandicap([10], 18), null);         // no allowance for one player
  assert.equal(scramblePlayingHandicap([1, 2, 3, 4, 5], 18), null);
});

test('net wins: a higher gross score can win on handicap', () => {
  const low = team('Scratchers', PAR18.map((p) => p - 1), 2);   // gross -18, net -20
  const high = team('Hackers', PAR18.map((p) => p - 1).map((s, i) => (i < 2 ? s + 1 : s)), 6); // gross -16, net -22
  const net = rankTeams([low, high], 18, 'final', 'net');
  assert.deepEqual(net.map((r) => [r.name, r.position, r.netToPar]), [['Hackers', 1, -22], ['Scratchers', 2, -20]]);
  const gross = rankTeams([low, high], 18, 'final', 'gross');
  assert.equal(gross[0].name, 'Scratchers');
});

test('live net is pro rata for holes played', () => {
  const [row] = rankTeams([team('A', [4, 4, 3, 5, 4, 4, 3, 5, 4], 10)], 18, 'live', 'net'); // 9 holes, level par
  assert.equal(row.status, 'playing');
  assert.equal(row.netToPar, -5); // half of 10
});

test('a final tie is broken by countback over the last 9 holes', () => {
  // Both level par overall; A is one better over the back nine.
  const a = PAR18.slice(); a[0] += 1; a[17] -= 1;
  const b = PAR18.slice(); b[17] += 1; b[0] -= 1;
  const rows = rankTeams([team('B', b), team('A', a)], 18, 'final', 'gross');
  assert.deepEqual(rows.map((r) => [r.name, r.position, r.countback]), [['A', 1, true], ['B', 2, true]]);
  // While live the same tie is shared.
  const live = rankTeams([team('B', b), team('A', a)], 18, 'live', 'gross');
  assert.deepEqual(live.map((r) => r.position), [1, 1]);
});

test('identical cards stay tied after countback', () => {
  const rows = rankTeams([team('A', PAR18), team('B', PAR18)], 18, 'final', 'net');
  assert.deepEqual(rows.map((r) => r.position), [1, 1]);
  assert.equal(rows[0].countback, undefined);
});

test('incomplete, unstarted and short-handed teams get no place, in that order', () => {
  const rows = rankTeams([
    team('Unable', PAR18, 0, { unable: true }),
    team('Quiet', []),
    team('Half', PAR18.slice(0, 9)),
    team('Done', PAR18),
  ], 18, 'final', 'net');
  assert.deepEqual(rows.map((r) => [r.name, r.status, r.position]), [
    ['Done', 'finished', 1], ['Half', 'dnf', null], ['Quiet', 'not_started', null], ['Unable', 'unable', null],
  ]);
});
