import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  countdownParts, eventTimeline, formatEventDates, londonMidnight, showTiles, testDates,
} from '../src/lib/eventStage';

const WEEK = { startDate: '2026-12-23T00:00:00.000Z', endDate: '2026-12-29T00:00:00.000Z' };
const at = (iso: string) => Date.parse(iso);

test('London midnight is 00:00 GMT in winter and 23:00 UTC the day before in summer', () => {
  assert.equal(new Date(londonMidnight('2026-12-23')).toISOString(), '2026-12-23T00:00:00.000Z');
  assert.equal(new Date(londonMidnight('2027-07-05')).toISOString(), '2027-07-04T23:00:00.000Z');
  // The days the clocks change.
  assert.equal(new Date(londonMidnight('2027-03-28')).toISOString(), '2027-03-28T00:00:00.000Z');
  assert.equal(new Date(londonMidnight('2027-10-31')).toISOString(), '2027-10-30T23:00:00.000Z');
});

test('the stage follows the week: before, during, grace, closed', () => {
  assert.equal(eventTimeline(WEEK, at('2026-12-20T10:00:00Z'), false).stage, 'before');
  assert.equal(eventTimeline(WEEK, at('2026-12-23T00:00:00Z'), false).stage, 'during');
  assert.equal(eventTimeline(WEEK, at('2026-12-29T23:59:59Z'), false).stage, 'during');
  assert.equal(eventTimeline(WEEK, at('2026-12-30T00:00:00Z'), false).stage, 'grace');
  assert.equal(eventTimeline(WEEK, at('2027-01-01T00:00:00Z'), false).stage, 'closed');
});

test('each stage counts down to the right moment', () => {
  const before = eventTimeline(WEEK, at('2026-12-20T10:00:00Z'), false);
  assert.equal(new Date(before.target!).toISOString(), '2026-12-23T00:00:00.000Z');
  const during = eventTimeline(WEEK, at('2026-12-25T10:00:00Z'), false);
  assert.equal(new Date(during.target!).toISOString(), '2026-12-30T00:00:00.000Z');
  // The Grace Period ends where the server says it does: 48h after the last day.
  const grace = eventTimeline(WEEK, at('2026-12-30T10:00:00Z'), false);
  assert.equal(new Date(grace.target!).toISOString(), '2027-01-01T00:00:00.000Z');
});

test('a summer week tees off at midnight UK time', () => {
  const july = { startDate: '2027-07-05T00:00:00.000Z', endDate: '2027-07-11T00:00:00.000Z' };
  assert.equal(eventTimeline(july, at('2027-07-04T22:59:59Z'), false).stage, 'before');
  assert.equal(eventTimeline(july, at('2027-07-04T23:00:00Z'), false).stage, 'during');
});

test('published results win over everything, and missing dates are unset', () => {
  assert.equal(eventTimeline(WEEK, at('2026-12-20T10:00:00Z'), true).stage, 'results');
  assert.equal(eventTimeline(null, Date.now(), false).stage, 'unset');
  assert.equal(eventTimeline({ startDate: '2026-12-23' }, Date.now(), false).stage, 'unset');
});

test('countdown parts', () => {
  const p = countdownParts(at('2026-12-23T00:00:00Z'), at('2026-12-20T21:58:30Z'));
  assert.deepEqual([p.days, p.hours, p.minutes, p.seconds], [2, 2, 1, 30]);
  assert.equal(countdownParts(0, 1000).totalMs, 0);
});

test('tiles only within 30 days', () => {
  const now = at('2026-01-01T00:00:00Z');
  assert.equal(showTiles(countdownParts(now + 29 * 86400000, now)), true);
  assert.equal(showTiles(countdownParts(now + 45 * 86400000, now)), false);
});

test('event dates read naturally', () => {
  assert.equal(formatEventDates('2026-12-23', '2026-12-29'), 'Wednesday 23 – Tuesday 29 December 2026');
  assert.equal(formatEventDates('2027-06-30', '2027-07-06'), 'Wednesday 30 June – Tuesday 6 July 2027');
  assert.equal(formatEventDates('2026-12-30', '2027-01-05'), 'Wednesday 30 December 2026 – Tuesday 5 January 2027');
  assert.equal(formatEventDates('2026-10-06', '2026-10-06'), 'Tuesday 6 October 2026');
});

test('the test-date switch works only where it is allowed', () => {
  assert.deepEqual(testDates('?testStart=2026-12-23', true), WEEK);
  assert.deepEqual(testDates('?testStart=2026-12-23&testEnd=2026-12-24', true), {
    startDate: '2026-12-23T00:00:00.000Z', endDate: '2026-12-24T00:00:00.000Z',
  });
  assert.equal(testDates('?testStart=2026-12-23', false), null);
  assert.equal(testDates('?testStart=soon', true), null);
  assert.equal(testDates('', true), null);
  // An end before the start falls back to a week.
  assert.deepEqual(testDates('?testStart=2026-12-23&testEnd=2026-12-01', true), WEEK);
});
