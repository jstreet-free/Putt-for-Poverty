import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOwnUpload, parseRoundSubmission } from '../api/_lib/rounds';

const UID = 'player-uid';
const storageUrl = (path: string) =>
  `https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/${encodeURIComponent(path)}?alt=media&token=abc`;
const CARD = storageUrl(`round-cards/${UID}/1720000000-card.jpg`);
const IGOLF = storageUrl(`round-igolf/${UID}/1720000000-igolf.jpg`);
const STROKES = [5, 4, 3, 6, 5, 4, 3, 5, 6, 5, 4, 3, 6, 5, 4, 3, 5, 6];
const BODY = { courseId: 'course1', datePlayed: '2027-07-06', strokes: STROKES, cardPhotoUrl: CARD, markerName: ' Alex Marker ' };

test('a photo in the player\'s own folder is accepted', () => {
  assert.equal(isOwnUpload(CARD, 'round-cards', UID), true);
});

test('someone else\'s photo, another folder or another site is refused', () => {
  assert.equal(isOwnUpload(storageUrl('round-cards/other-uid/card.jpg'), 'round-cards', UID), false);
  assert.equal(isOwnUpload(storageUrl(`avatars/${UID}/me.jpg`), 'round-cards', UID), false);
  assert.equal(isOwnUpload(`https://evil.example/o/${encodeURIComponent(`round-cards/${UID}/`)}`, 'round-cards', UID), false);
  assert.equal(isOwnUpload(CARD.replace('https:', 'http:'), 'round-cards', UID), false);
  assert.equal(isOwnUpload('not a url', 'round-cards', UID), false);
});

test('a complete submission is read and tidied', () => {
  assert.deepEqual(parseRoundSubmission(BODY, UID), { ...BODY, markerName: 'Alex Marker' });
});

test('optional extras are kept when they are right', () => {
  const parsed = parseRoundSubmission({ ...BODY, markerCdh: ' 1000000002 ', igolfScreenshotUrl: IGOLF, checkInId: 'abcDEF123' }, UID);
  assert.equal(parsed.markerCdh, '1000000002');
  assert.equal(parsed.igolfScreenshotUrl, IGOLF);
  assert.equal(parsed.checkInId, 'abcDEF123');
});

test('extra fields in the request are dropped', () => {
  const parsed = parseRoundSubmission({ ...BODY, status: 'approved', points: 50 }, UID) as any;
  assert.equal(parsed.status, undefined);
  assert.equal(parsed.points, undefined);
});

test('a card photo is required, and must be the player\'s own', () => {
  assert.throws(() => parseRoundSubmission({ ...BODY, cardPhotoUrl: undefined }, UID), /signed scorecard/);
  assert.throws(() => parseRoundSubmission({ ...BODY, cardPhotoUrl: storageUrl('round-cards/x/c.jpg') }, UID), /signed scorecard/);
});

test('bad parts are refused with a reason', () => {
  assert.throws(() => parseRoundSubmission({ ...BODY, courseId: '../x' }, UID), /course/);
  assert.throws(() => parseRoundSubmission({ ...BODY, strokes: STROKES.slice(1) }, UID), /18 holes/);
  assert.throws(() => parseRoundSubmission({ ...BODY, markerName: '' }, UID), /marker/);
  assert.throws(() => parseRoundSubmission({ ...BODY, markerCdh: '12' }, UID), /CDH/);
  assert.throws(() => parseRoundSubmission({ ...BODY, igolfScreenshotUrl: CARD }, UID), /England Golf/);
  assert.throws(() => parseRoundSubmission({ ...BODY, checkInId: 'a/b' }, UID), /check-in/);
  assert.throws(() => parseRoundSubmission({ ...BODY, datePlayed: 5 }, UID), /date/);
});
