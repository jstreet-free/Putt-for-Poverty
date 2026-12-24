import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoundCount, roundsBought } from '../src/lib/adjustRounds';

test('only whole numbers from 1 to 20 can be given', () => {
  assert.equal(parseRoundCount('1'), 1);
  assert.equal(parseRoundCount('20'), 20);
  for (const bad of ['', '0', '-1', '1.5', '21', '1e1', 'two']) assert.equal(parseRoundCount(bad), null, bad);
});

test('given rounds do not count as bought, and a deleted player changes nothing', () => {
  const players = [{ id: 'a', paidRounds: 3 }, { id: 'b', paidRounds: 1 }, { id: 'c' }];
  assert.equal(roundsBought(players, new Map([['a', 2], ['gone', 5]])), 2);
});

test('taking back a bought round leaves its money counted', () => {
  assert.equal(roundsBought([{ id: 'a', paidRounds: 0 }], new Map([['a', -1]])), 1);
});
