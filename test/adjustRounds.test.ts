import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoundCount } from '../src/lib/adjustRounds';

test('only whole numbers from 1 to 20 can be given', () => {
  assert.equal(parseRoundCount('1'), 1);
  assert.equal(parseRoundCount('20'), 20);
  for (const bad of ['', '0', '-1', '1.5', '21', '1e1', 'two']) assert.equal(parseRoundCount(bad), null, bad);
});
