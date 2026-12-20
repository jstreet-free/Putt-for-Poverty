import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  GRACE_HOURS, eventWindow, submissionWindowError, validateMarkerName, validateStrokes,
} from '../api/_lib/roundRules';

// Event Week: Mon 5 July to Sun 11 July 2027, as the admin settings store it.
const DATES = { startDate: '2027-07-05T00:00:00.000Z', endDate: '2027-07-11T00:00:00.000Z' };
const at = (iso: string) => Date.parse(iso);

test('the client and server copies of the round rules are identical', () => {
  const body = (path: string) => {
    const text = fs.readFileSync(path, 'utf8');
    return text.slice(text.indexOf('// What a Round must be'));
  };
  assert.equal(body('src/lib/roundRules.ts'), body('api/_lib/roundRules.ts'));
});

test('the window runs from the first to the last day, plus 48 hours', () => {
  assert.equal(GRACE_HOURS, 48);
  const w = eventWindow(DATES)!;
  assert.equal(w.startDay, '2027-07-05');
  assert.equal(w.endDay, '2027-07-11');
  assert.equal(new Date(w.deadline).toISOString(), '2027-07-14T00:00:00.000Z');
});

test('no window until both dates are set the right way round', () => {
  assert.equal(eventWindow({}), null);
  assert.equal(eventWindow({ startDate: DATES.startDate }), null);
  assert.equal(eventWindow({ startDate: DATES.endDate, endDate: DATES.startDate }), null);
  assert.match(submissionWindowError({}, '2027-07-06', at('2027-07-06T18:00:00Z'))!, /not been set/);
});

test('a round played during the week can be submitted that day', () => {
  assert.equal(submissionWindowError(DATES, '2027-07-06', at('2027-07-06T18:00:00Z')), null);
});

test('rounds before or after the week do not count', () => {
  assert.match(submissionWindowError(DATES, '2027-07-04', at('2027-07-06T18:00:00Z'))!, /from 2027-07-05 to 2027-07-11/);
  assert.match(submissionWindowError(DATES, '2027-07-12', at('2027-07-12T18:00:00Z'))!, /from 2027-07-05 to 2027-07-11/);
});

test('the last day\'s round can come in during the Grace Period, not after', () => {
  assert.equal(submissionWindowError(DATES, '2027-07-11', at('2027-07-13T23:59:00Z')), null);
  assert.match(submissionWindowError(DATES, '2027-07-11', at('2027-07-14T00:01:00Z'))!, /no longer/);
});

test('a date in the future is refused', () => {
  assert.match(submissionWindowError(DATES, '2027-07-09', at('2027-07-06T18:00:00Z'))!, /hasn't happened/);
  // Tomorrow in UTC is still allowed (players ahead of UTC).
  assert.equal(submissionWindowError(DATES, '2027-07-07', at('2027-07-06T23:30:00Z')), null);
});

test('the date must be a real YYYY-MM-DD day', () => {
  assert.match(submissionWindowError(DATES, '6 July', at('2027-07-06T18:00:00Z'))!, /date you played/);
  assert.match(submissionWindowError(DATES, '2027-07-32', at('2027-07-06T18:00:00Z'))!, /date you played/);
});

const CARD = [5, 4, 3, 6, 5, 4, 3, 5, 6, 5, 4, 3, 6, 5, 4, 3, 5, 6];

test('a full card is fine, and so is one with picked-up holes', () => {
  assert.equal(validateStrokes(CARD), null);
  assert.equal(validateStrokes(CARD.map((s, i) => (i === 3 ? null : s))), null);
});

test('a card needs 18 holes of whole numbers from 1 to 20', () => {
  assert.match(validateStrokes(CARD.slice(0, 17))!, /each of the 18 holes/);
  assert.match(validateStrokes(CARD.map((s, i) => (i === 0 ? 0 : s)))!, /from 1 to 20/);
  assert.match(validateStrokes(CARD.map((s, i) => (i === 0 ? 21 : s)))!, /from 1 to 20/);
  assert.match(validateStrokes(CARD.map((s, i) => (i === 0 ? 4.5 : s)))!, /from 1 to 20/);
  assert.match(validateStrokes('5,4,3')!, /each of the 18 holes/);
});

test('an empty card is refused', () => {
  assert.match(validateStrokes(CARD.map(() => null))!, /scores from your card/);
});

test('the marker needs a name', () => {
  assert.equal(validateMarkerName('Alex Marker'), null);
  assert.match(validateMarkerName(' ')!, /marker/);
  assert.match(validateMarkerName('x'.repeat(81))!, /marker/);
  assert.match(validateMarkerName(undefined)!, /marker/);
});
