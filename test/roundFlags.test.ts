import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FlagRound, FlagContext, roundFlags, HIGH_SCORE_POINTS } from '../src/lib/roundFlags';

// Belfry (near Birmingham) as home; a course 5 miles away; one ~110 miles
// away (London); one in Paris; one in New York.
const HOME = { lat: 52.5620, lng: -1.7350 };
const NEAR = { lat: 52.6200, lng: -1.6600 };
const LONDON = { lat: 51.5072, lng: -0.1276 };
const PARIS = { lat: 48.8566, lng: 2.3522 };
const NEW_YORK = { lat: 40.7128, lng: -74.0060 };

const COURSES: FlagContext['courses'] = new Map([
  ['near', { ...NEAR, ready: true }],
  ['london', { ...LONDON, ready: true }],
  ['paris', { ...PARIS, ready: true }],
  ['ny', { ...NEW_YORK, ready: true }],
  ['unchecked', { ...NEAR, ready: false }],
  ['nowhere', { ready: true }],
]);

const PLAYERS: FlagContext['players'] = [
  { userId: 'me', name: 'Sam Player', cdhNumber: '1000000001' },
  { userId: 'pal', name: 'Alex Marker', cdhNumber: '1000000002' },
];

function round(over: Partial<FlagRound> = {}): FlagRound {
  return {
    id: 'r1',
    userId: 'me',
    courseId: 'near',
    datePlayed: '2027-07-05',
    checkIn: { lat: NEAR.lat, lng: NEAR.lng, at: '2027-07-05T08:10:00.000Z' },
    igolfScreenshotUrl: 'https://example.test/igolf.png',
    markerName: 'Pat Friend',
    points: 34,
    ...over,
  };
}

function context(rounds: FlagRound[], over: Partial<FlagContext> = {}): FlagContext {
  return { home: HOME, courses: COURSES, players: PLAYERS, rounds, ...over };
}

const codes = (r: FlagRound, ctx: FlagContext) => roundFlags(r, ctx).map((f) => f.code);

test('a normal round near home with everything filled in has no flags', () => {
  const r = round();
  assert.deepEqual(roundFlags(r, context([r])), []);
});

test('every flag comes with a sentence an admin can read', () => {
  const r = round({ courseId: 'ny', checkIn: null, igolfScreenshotUrl: '', points: 45 });
  for (const flag of roundFlags(r, context([r]))) assert.ok(flag.message.length > 10, flag.code);
});

test('1. a course more than 50 miles from the home club', () => {
  const r = round({ courseId: 'london', checkIn: { ...LONDON, at: '2027-07-05T08:00:00.000Z' } });
  assert.deepEqual(codes(r, context([r])), ['far-from-home']);
});

test('1. no flag when the home club has no map point', () => {
  const r = round({ courseId: 'london', checkIn: { ...LONDON, at: '2027-07-05T08:00:00.000Z' } });
  assert.deepEqual(codes(r, context([r], { home: null })), []);
});

test('2. two rounds on the same day', () => {
  const a = round({ id: 'a' });
  const b = round({ id: 'b' });
  assert.deepEqual(codes(a, context([a, b])), ['same-day']);
});

test('2. Paris on Monday, New York on Tuesday is too far to travel', () => {
  const paris = round({ id: 'p', courseId: 'paris', datePlayed: '2027-07-05', checkIn: { ...PARIS, at: '2027-07-05T08:00:00.000Z' } });
  const ny = round({ id: 'n', courseId: 'ny', datePlayed: '2027-07-06', checkIn: { ...NEW_YORK, at: '2027-07-06T13:00:00.000Z' } });
  const ctx = context([paris, ny], { home: null });
  assert.deepEqual(codes(ny, ctx), ['impossible-travel']);
  assert.deepEqual(codes(paris, ctx), ['impossible-travel']);
});

test('2. London one day and near home the next is fine', () => {
  const london = round({ id: 'l', courseId: 'london', datePlayed: '2027-07-05', checkIn: { ...LONDON, at: '2027-07-05T08:00:00.000Z' } });
  const near = round({ id: 'n', datePlayed: '2027-07-06', checkIn: { ...NEAR, at: '2027-07-06T08:00:00.000Z' } });
  assert.deepEqual(codes(near, context([london, near])), []);
});

test('3. a missing check-in', () => {
  const r = round({ checkIn: null });
  assert.deepEqual(codes(r, context([r])), ['no-check-in']);
});

test('3. a check-in more than a mile from the course', () => {
  const r = round({ checkIn: { ...HOME, at: '2027-07-05T08:00:00.000Z' } }); // ~5 miles away
  assert.deepEqual(codes(r, context([r])), ['check-in-far']);
});

test('3. a check-in from another day', () => {
  const r = round({ checkIn: { ...NEAR, at: '2027-07-03T08:00:00.000Z' } });
  assert.deepEqual(codes(r, context([r])), ['check-in-wrong-day']);
});

test('3. the check-in distance is skipped when the course has no map point', () => {
  const r = round({ courseId: 'nowhere', checkIn: { ...PARIS, at: '2027-07-05T08:00:00.000Z' } });
  assert.deepEqual(codes(r, context([r], { home: null })), []);
});

test('4. more than 42 Stableford points', () => {
  assert.equal(HIGH_SCORE_POINTS, 42);
  const fine = round({ points: 42 });
  const high = round({ points: 43 });
  assert.deepEqual(codes(fine, context([fine])), []);
  assert.deepEqual(codes(high, context([high])), ['high-score']);
});

test('5. no England Golf screenshot', () => {
  const r = round({ igolfScreenshotUrl: undefined });
  assert.deepEqual(codes(r, context([r])), ['no-igolf']);
});

test('6. a course that is not Event-Ready', () => {
  const r = round({ courseId: 'unchecked', points: null });
  assert.deepEqual(codes(r, context([r])), ['course-not-ready']);
});

test('7. the marker is a player but has no round at that course that day', () => {
  const r = round({ markerName: '  alex   MARKER ' });
  assert.deepEqual(codes(r, context([r])), ['marker-mismatch']);
});

test('7. the marker matched by CDH number, with no matching round', () => {
  const r = round({ markerName: 'A. Marker', markerCdh: '1000000002' });
  assert.deepEqual(codes(r, context([r])), ['marker-mismatch']);
});

test('7. no flag when the marker played the same course the same day', () => {
  const mine = round({ markerName: 'Alex Marker' });
  const theirs = round({ id: 'r2', userId: 'pal', markerName: 'Sam Player' });
  assert.deepEqual(codes(mine, context([mine, theirs])), []);
});

test('7. no flag when the marker is not in the event', () => {
  const r = round({ markerName: 'Someone Else' });
  assert.deepEqual(codes(r, context([r])), []);
});

test('7. a player cannot be their own marker', () => {
  const r = round({ markerName: 'Sam Player' });
  assert.deepEqual(codes(r, context([r])), ['self-marked']);
});

test('only this player\'s rounds count for same-day and travel checks', () => {
  const mine = round({ id: 'a' });
  const someoneElses = round({ id: 'b', userId: 'pal' });
  assert.deepEqual(codes(mine, context([mine, someoneElses])), []);
});

test('a handicap changed after it was checked is flagged with both numbers, until accepted', () => {
  const codes = (r: Partial<FlagRound>, accepted: number | null) =>
    roundFlags(round(r), { home: HOME, courses: COURSES, players: PLAYERS, rounds: [], verifiedHandicap: accepted });
  const flag = codes({ handicapIndex: 24, verifiedHandicap: 18.4 }, 18.4).find((f) => f.code === 'handicap-changed');
  assert.match(flag!.message, /24.*18\.4/);
  const has = (r: Partial<FlagRound>, accepted: number | null) => codes(r, accepted).some((f) => f.code === 'handicap-changed');
  assert.equal(has({ handicapIndex: 18.4, verifiedHandicap: 18.4 }, 18.4), false);
  assert.equal(has({ handicapIndex: 24, verifiedHandicap: 18.4 }, 24), false);           // accepted since
  assert.equal(has({ handicapIndex: 18.4, verifiedHandicap: 18.4 }, 24), false);         // an earlier round, right at the time
  assert.equal(has({ handicapIndex: 24, verifiedHandicap: 18.4, handicapOverride: 18.4 }, 18.4), false);
  assert.equal(has({ handicapIndex: 24 }, 18.4), true);                                  // sent before they were verified
  assert.equal(has({ handicapIndex: 24 }, null), false);                                 // nothing checked to compare with
});
