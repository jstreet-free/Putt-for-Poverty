// Payments, fixes, course deletion and the leaderboards against the
// Firestore emulator. Never runs against a real database.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error('Refusing to run: FIRESTORE_EMULATOR_HOST is not set (this test writes to Firestore).');
}
delete process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
delete process.env.RESEND_API_KEY;

const { db } = await import('../api/_lib/firebaseAdmin');
const { submit, resubmit, review } = await import('../api/rounds');
const { deleteCourse } = await import('../api/courses');
const { creditSession } = await import('../api/_lib/payments');
const { rebuildBoards } = await import('../api/_lib/boardStore');
const { Timestamp } = await import('firebase-admin/firestore');

const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const SI = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 2, 16, 12, 4, 14, 18, 6, 10];
const TEE = { strokeIndex: SI, slope: 128, courseRating: 70.4 };
const today = new Date().toISOString().slice(0, 10);
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
const photo = (uid: string, name = 'card') => `https://firebasestorage.googleapis.com/v0/b/demo/o/${encodeURIComponent(`round-cards/${uid}/${name}.jpg`)}?alt=media`;
const body = (uid: string, under = 0, over: object = {}) => ({
  courseId: 'belfry', datePlayed: today, strokes: PARS.map((p, i) => (i < under ? p : p + 1)), cardPhotoUrl: photo(uid), markerName: 'Alex Marker', ...over,
});

beforeEach(async () => {
  for (const c of await db.listCollections()) {
    const snap = await c.get();
    await Promise.all(snap.docs.map((d) => d.ref.delete()));
  }
  await db.doc('settings/event').set({ startDate: day(-2), endDate: day(3) });
  await db.doc('courses/belfry').set({ name: 'Belfry', holes: 18, pars: PARS, checked: true, tees: { men: TEE } });
});

async function player(uid: string, over: object = {}, paid = 5) {
  await db.doc(`users/${uid}`).set({
    name: uid.toUpperCase(), golfClub: 'Belfry', clubPostcode: 'B76 9PR', gender: 'male', handicap: 18.4,
    cdhNumber: '1000000001', membershipProofUrl: 'https://example.test/p.png', ...over,
  });
  await db.doc(`participants/${uid}`).set({ userId: uid, name: uid.toUpperCase(), golfClub: 'Belfry', handicap: 18.4, paidRounds: paid, usedRounds: 0 });
}
const get = async (path: string) => (await db.doc(path).get()).data();
const approve = (roundId: string) => review('admin', { roundId, decision: 'approve' });
const session = (over: object = {}) => ({
  id: 'cs_test_1', livemode: false, payment_status: 'paid', amount_total: 6000, currency: 'gbp', metadata: { userId: 'ann', rounds: '3' }, ...over,
});

test('the browser and the webhook at the same moment credit a payment once', async () => {
  await player('ann', {}, 0);
  const results = await Promise.all([creditSession(session()), creditSession(session()), creditSession(session())]);
  assert.equal(results.filter((r) => r!.credited).length, 1);
  assert.equal((await get('participants/ann'))!.paidRounds, 3);
  assert.deepEqual([(await get('settings/eventTotals'))!.testRaisedPence, (await get('settings/eventTotals'))!.raisedPence], [6000, undefined]);
});

test('real money is counted apart from test payments', async () => {
  await player('ann', {}, 0);
  await creditSession(session());
  await db.doc('settings/event').update({ realPayments: true });
  await creditSession(session({ id: 'cs_live_1', livemode: true, amount_total: 2000, metadata: { userId: 'ann' } }));
  assert.equal(await creditSession(session({ id: 'cs_test_2' })), null); // test mode is over
  const totals = (await get('settings/eventTotals'))!;
  assert.deepEqual([totals.raisedPence, totals.testRaisedPence], [2000, 6000]);
  assert.equal((await get('participants/ann'))!.paidRounds, 4);
});

test('an unpaid session, or one with no player, credits nothing', async () => {
  await player('ann', {}, 0);
  assert.equal(await creditSession(session({ payment_status: 'unpaid' })), null);
  assert.equal(await creditSession(session({ metadata: {} })), null);
  assert.equal((await get('participants/ann'))!.paidRounds, 0);
});

test('rounds paid for before there is a participant record are kept', async () => {
  await creditSession(session());
  assert.equal((await get('users/ann'))!.pendingPaidRounds, 3);
});

test('sending the same round twice takes one credit', async () => {
  await player('ann');
  const again = body('ann', 0, { submissionId: 'abc-123' });
  const a = await submit('ann', again);
  const b = await submit('ann', again);
  assert.equal(a.id, b.id);
  assert.equal((await get('participants/ann'))!.usedRounds, 1);
  assert.equal((await db.collection('rounds').get()).size, 1);
});

test('a round sent back is fixed without a credit, and keeps its handicap', async () => {
  await player('ann');
  await db.doc('checkIns/k1').set({ userId: 'ann', lat: 52, lng: -1, at: Timestamp.now() });
  const { id } = await submit('ann', body('ann', 0, { checkInId: 'k1' }));
  await assert.rejects(resubmit('ann', { ...body('ann'), roundId: id }), /isn't waiting/);
  await assert.rejects(review('admin', { roundId: id, decision: 'fix', reason: '' }), /reason/);
  await review('admin', { roundId: id, decision: 'fix', reason: 'The photo is blurry' });
  await assert.rejects(approve(id), /still fixing/);
  await db.doc('users/ann').update({ handicap: 30 });
  await assert.rejects(resubmit('bob', { ...body('bob'), roundId: id }), /No such round/);
  await resubmit('ann', { ...body('ann', 2, { cardPhotoUrl: photo('ann', 'clear') }), roundId: id });
  const round = (await get(`rounds/${id}`))!;
  assert.equal(round.status, 'submitted');
  assert.equal(round.handicapIndex, 18.4);
  assert.equal(round.fix, undefined);
  assert.equal(round.fixes[0].reason, 'The photo is blurry');
  assert.deepEqual(round.fixes[0].before.strokes, body('ann').strokes);
  assert.equal(round.checkIn, undefined);                                // left off this time
  assert.equal((await get('checkIns/k1'))!.roundId, undefined);          // so it's free again
  assert.equal((await get('participants/ann'))!.usedRounds, 1);
  await approve(id);
});

test('the handicap an admin had checked is saved with the round', async () => {
  await player('ann', { handicap: 24, verification: { status: 'verified', handicap: 18.4 } });
  const { id } = await submit('ann', body('ann'));
  const round = (await get(`rounds/${id}`))!;
  assert.deepEqual([round.handicapIndex, round.verifiedHandicap], [24, 18.4]);
});

test('scorecard details wait for an admin, and bad ones never block a round', async () => {
  await player('ann');
  await db.doc('courses/new').set({ name: 'New', holes: 18, pars: PARS, checked: false });
  const bad = await submit('ann', body('ann', 0, { courseId: 'new', courseDetails: { ...TEE, slope: 999 } }));
  assert.equal((await get('courses/new'))!.suggestedTees, undefined);
  const { id } = await submit('ann', body('ann', 0, { courseId: 'new', courseDetails: TEE }));
  const saved = (await get('courses/new'))!;
  assert.equal(saved.suggestedTees.men.slope, 128);
  assert.equal(saved.suggestedTees.men.roundId, id);
  assert.equal(saved.tees, undefined);
  assert.ok(bad.id);
  // A course that has its tees keeps them.
  await submit('ann', body('ann', 0, { courseDetails: { ...TEE, slope: 60 } }));
  assert.equal((await get('courses/belfry'))!.suggestedTees, undefined);
});

test('a course with a round on it cannot be deleted', async () => {
  await player('ann');
  await submit('ann', body('ann'));
  await assert.rejects(deleteCourse('belfry'), /1 round was played here/);
  assert.ok(await get('courses/belfry'));
  await db.doc('courses/unused').set({ name: 'Unused', holes: 18, pars: PARS });
  await deleteCourse('unused');
  assert.equal(await get('courses/unused'), undefined);
});

test('nobody moves until a round is approved; then the board and the move are saved', async () => {
  await player('ann');
  await player('bob');
  const ann = await submit('ann', body('ann', 3));
  assert.equal(await get('leaderboards/current'), undefined);
  await approve(ann.id);
  const bob = await submit('bob', body('bob', 5));
  await approve(bob.id);

  const board = (await get('leaderboards/current'))!;
  assert.deepEqual(board.main.map((r: any) => [r.userId, r.position]), [['bob', 1], ['ann', 2]]);
  assert.ok(!/points|best/.test(JSON.stringify(board.main)));
  assert.deepEqual(board.fun.map((r: any) => r.points), [null, null]);
  const progress = (await get('playerProgress/bob'))!;
  assert.deepEqual(progress.move.passed.map((p: any) => p.userId), ['ann']);
  assert.ok(progress.badges['first-round']);

  // Watching it survives the next rebuild; an approved round taken away moves them back.
  await db.doc('playerProgress/bob').update({ seenAt: progress.move.at });
  await review('admin', { roundId: bob.id, decision: 'reject', reason: 'Wrong card', returnCredit: true });
  assert.deepEqual((await get('leaderboards/current'))!.main.map((r: any) => r.userId), ['ann']);
  assert.equal((await get('playerProgress/bob'))!.seenAt, progress.move.at);
  assert.deepEqual((await get('playerProgress/bob'))!.badges, {});
});

test('two admins approving at once leave both players on the board', async () => {
  await Promise.all(['ann', 'bob', 'cat'].map((u) => player(u)));
  const ids = [];
  for (const [i, u] of ['ann', 'bob', 'cat'].entries()) ids.push((await submit(u, body(u, i))).id);
  await Promise.all(ids.map(approve));
  assert.equal((await get('leaderboards/current'))!.main.length, 3);
});

test('a course checked later puts its approved rounds on the board', async () => {
  await player('ann');
  await db.doc('courses/late').set({ name: 'Late', holes: 18, pars: PARS, checked: false });
  await approve((await submit('ann', body('ann', 0, { courseId: 'late' }))).id);
  assert.equal((await get('leaderboards/current'))!.main.length, 0);
  await db.doc('courses/late').update({ checked: true, tees: { men: TEE } });
  await rebuildBoards();
  assert.equal((await get('leaderboards/current'))!.main.length, 1);
  assert.equal((await get('playerProgress/ann'))!.move.first, true);
});

test('a new event starts from an empty board and keeps the badges', async () => {
  await player('ann');
  await approve((await submit('ann', body('ann'))).id);
  await db.doc('settings/event').set({ startDate: day(100), endDate: day(106) });
  await rebuildBoards();
  assert.deepEqual((await get('leaderboards/current'))!.main, []);
  assert.ok((await get('playerProgress/ann'))!.badges['first-round']);
});
