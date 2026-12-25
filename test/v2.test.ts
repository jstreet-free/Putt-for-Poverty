import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuantity, stripeKey } from '../api/_lib/payments';
import { emailText, renderEmail } from '../api/_lib/emailText';
import { emailsOn } from '../api/_lib/email';
import { PICKED_UP, detailsAsTee, emptyHoles, newDraft, newest, parseDraft, strokesOf } from '../src/lib/draft';
import { inTestMode, testModeCountdown } from '../src/lib/testMode';
import { ordinal, wrapLines } from '../src/lib/sharePicture';
import { heldUpCourses } from '../src/lib/heldUpRounds';
import type { Course } from '../src/types';

const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const SI = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 2, 16, 12, 4, 14, 18, 6, 10];

test('test mode never gets a live key, and real payments never a test one', () => {
  assert.equal(stripeKey(false, { STRIPE_SECRET_KEY: 'sk_live_x' }), null);
  assert.equal(stripeKey(false, { STRIPE_SECRET_KEY: 'sk_test_x' }), 'sk_test_x');
  assert.equal(stripeKey(false, { STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_TEST_SECRET_KEY: 'sk_test_y' }), 'sk_test_y');
  assert.equal(stripeKey(false, { STRIPE_TEST_SECRET_KEY: 'sk_live_wrong_box' }), null);
  assert.equal(stripeKey(true, { STRIPE_SECRET_KEY: 'sk_test_x' }), null);
  assert.equal(stripeKey(true, { STRIPE_SECRET_KEY: 'sk_live_x' }), 'sk_live_x');
  assert.equal(stripeKey(true, {}), null);
});

test('how many rounds can be bought at once', () => {
  assert.deepEqual([undefined, 1, 7, 50].map(parseQuantity), [1, 1, 7, 50]);
  assert.deepEqual([0, -1, 1.5, 51, '3', null, NaN].map(parseQuantity), Array(7).fill(null));
});

test('emails stay off until both settings are there', () => {
  assert.equal(emailsOn({}), false);
  assert.equal(emailsOn({ RESEND_API_KEY: 'x' }), false);
  assert.equal(emailsOn({ RESEND_API_KEY: 'x', EMAIL_FROM: 'a@b.c' }), true);
});

test('what a player types never becomes HTML in an email', () => {
  const { html } = renderEmail({ kind: 'round-fix', courseName: '<b>Club</b>', reason: '"><script>x</script>' }, '<i>Sam</i>', 'https://x.test/');
  assert.ok(!/<script|<b>|<i>/.test(html));
  assert.ok(html.includes('https://x.test/my-rounds'));
});

test('a test payment says no money was taken; the approval gives nothing away', () => {
  assert.match(emailText({ kind: 'payment', rounds: 2, amountPence: 4000, live: false }).paragraphs.join(' '), /£40\.00.*no real money/);
  assert.doesNotMatch(JSON.stringify(emailText({ kind: 'round-approved', courseName: 'Belfry' })), /place \d|\d+ points/);
});

test('a draft turns into what the server gets', () => {
  const entries = ['4', PICKED_UP, '', '12', ...Array(14).fill('5')];
  assert.deepEqual(strokesOf(entries).slice(0, 4), [4, null, null, 12]);
  assert.deepEqual(emptyHoles(entries), [3]);
});

test('the newer copy of a draft wins, and a finished round stays finished', () => {
  const draft = { data: JSON.stringify(newDraft('2027-07-02')), updatedAt: '2027-07-02T10:00:00Z' };
  const finished = { data: '', updatedAt: '2027-07-02T11:00:00Z' };
  assert.equal(parseDraft(newest(draft, finished)), null);
  assert.equal(parseDraft(newest(finished, draft)), null);
  assert.equal(parseDraft(newest(null, draft))!.datePlayed, '2027-07-02');
  assert.equal(parseDraft({ data: '{broken', updatedAt: '' }), null);
  assert.equal(parseDraft({ data: '{"strokes":[1]}', updatedAt: '' }), null);
});

test('scorecard details only count when complete and right', () => {
  const good = { slope: '128', courseRating: '70.4', strokeIndex: SI.map(String) };
  assert.equal(detailsAsTee(good, PARS)!.slope, 128);
  assert.equal(detailsAsTee({ ...good, slope: '' }, PARS), null);
  assert.equal(detailsAsTee({ ...good, strokeIndex: Array(18).fill('') }, PARS), null);
});

test('test mode is on until an admin turns real payments on, whatever the date', () => {
  assert.equal(inTestMode({}), true);
  assert.equal(inTestMode({ testModeEnds: '2020-01-01' }), true);
  assert.equal(inTestMode({ realPayments: true }), false);
  assert.deepEqual(testModeCountdown({}, Date.parse('2027-01-22T22:00:00Z')), { date: '24 January', left: '1 day 2 hours' });
  assert.equal(testModeCountdown({}, Date.parse('2027-01-24T00:00:01Z')), null);
});

test('places in words, and long names that still fit the picture', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 102, 111].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '102nd', '111th']);
  const fits = (s: string) => s.length <= 10;
  assert.deepEqual(wrapLines('Sam Player', fits, 2), ['Sam Player']);
  const long = wrapLines('Bartholomew Featherstonehaugh Smythe', fits, 2);
  assert.equal(long.length, 2);
  assert.ok(long[1].endsWith('…') && long[1].length <= 10);
});

test('which courses hold up rounds, and for which tees', () => {
  const tee = { strokeIndex: SI, slope: 128, courseRating: 70.4 };
  const base = { holes: 18, pars: PARS, checked: true } as Course;
  const courses = new Map([['men', { ...base, tees: { men: tee } }], ['new', { ...base, checked: false }]]);
  const r = (courseId: string, tee: 'men' | 'women', status: any = 'submitted') => ({ courseId, tee, status });
  const held = heldUpCourses([r('men', 'men'), r('men', 'women'), r('new', 'men'), r('new', 'men', 'approved'), r('new', 'women', 'rejected'), r('gone', 'men')], courses);
  assert.deepEqual([...held.values()], [{ courseId: 'men', rounds: 1, tees: ['women'] }, { courseId: 'new', rounds: 2, tees: ['men'] }]);
});
