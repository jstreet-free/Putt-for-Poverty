import { test } from 'node:test';
import assert from 'node:assert/strict';
import { personRows, searchPeople } from '../src/lib/participantList';

const users = new Map<string, any>([
  ['a', { id: 'a', name: 'Zoë Baker', email: 'zoe.b@example.com', pendingPaidRounds: 2 }],
  ['b', { id: 'b', name: 'Adam Smith', email: 'Golfer99@example.com', role: 'admin' }],
  ['c', { id: 'c', email: 'noname@example.com', status: 'suspended' }],
]);
const participants = new Map<string, any>([
  ['b', { id: 'b', name: 'Adam Smith', paidRounds: 3, usedRounds: 1 }],
  ['d', { id: 'd', name: 'Old Record', golfClub: 'Club', paidRounds: 1, usedRounds: 2 }],
]);
const rows = personRows(users, participants);
const find = (q: string) => searchPeople(rows, q).map((r) => r.id);

test('everyone is listed once, by name, with the nameless last', () => {
  assert.deepEqual(rows.map((r) => r.id), ['b', 'd', 'a', 'c']);
});

test('credits include waiting ones and never go below zero', () => {
  assert.deepEqual(rows.map((r) => [r.id, r.total, r.used, r.left]), [['b', 3, 1, 2], ['d', 1, 2, 0], ['a', 2, 0, 2], ['c', 0, 0, 0]]);
  assert.equal(rows.find((r) => r.id === 'b')!.admin, true);
  assert.equal(rows.find((r) => r.id === 'c')!.suspended, true);
});

test('search finds by part of a name or email, whatever the case or accents', () => {
  assert.deepEqual(find('zoe'), ['a']);
  assert.deepEqual(find('smith ADAM'), ['b']);
  assert.deepEqual(find('golfer99'), ['b']);
  assert.deepEqual(find('noname@'), ['c']);
  assert.deepEqual(find('nobody'), []);
  assert.equal(find('  ').length, 4);
});
