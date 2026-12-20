// /api/rounds against the Firestore emulator: the credit, check-in and
// review transactions. Never runs against a real database.
//
//   npm run test:emulator   (with the rules tests), or on its own:
//   firebase emulators:exec --only firestore --project demo-putt "npx tsx --test test/rounds.emulator.ts"
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error('Refusing to run: FIRESTORE_EMULATOR_HOST is not set (this test writes to Firestore).');
}
delete process.env.FIREBASE_SERVICE_ACCOUNT_KEY;

const { db } = await import('../api/_lib/firebaseAdmin');
const { submit, review } = await import('../api/rounds');
const { Timestamp } = await import('firebase-admin/firestore');

const UID = 'player-uid';
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const SI = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 2, 16, 12, 4, 14, 18, 6, 10];
const url = (path: string) => `https://firebasestorage.googleapis.com/v0/b/demo/o/${encodeURIComponent(path)}?alt=media`;
const today = new Date().toISOString().slice(0, 10);
const daysFromToday = (n: number) => new Date(Date.now() + n * 86400000).toISOString();

const BODY = {
  courseId: 'belfry',
  datePlayed: today,
  strokes: PARS.map((p) => p + 1),
  cardPhotoUrl: url(`round-cards/${UID}/card.jpg`),
  markerName: 'Alex Marker',
};

async function clear() {
  for (const name of ['rounds', 'checkIns', 'participants', 'users', 'courses', 'settings', 'publishedResults']) {
    const snap = await db.collection(name).get();
    await Promise.all(snap.docs.map((d) => d.ref.delete()));
  }
}

async function seed({ paid = 1, used = 0, profile = {} as Record<string, unknown> } = {}) {
  await db.doc('settings/event').set({ dateLabel: 'x', startDate: daysFromToday(-2), endDate: daysFromToday(3) });
  await db.doc(`users/${UID}`).set({
    name: 'Sam Player', golfClub: 'Belfry', clubPostcode: 'B76 9PR', gender: 'male', handicap: 18.4,
    cdhNumber: '1000000001', membershipProofUrl: 'https://example.test/p.png', ...profile,
  });
  await db.doc(`participants/${UID}`).set({ userId: UID, name: 'Sam Player', golfClub: 'Belfry', handicap: 18.4, paidRounds: paid, usedRounds: used });
  await db.doc('courses/belfry').set({
    name: 'Belfry', holes: 18, pars: PARS, checked: true, source: 'typed', addedBy: 'a', addedByName: 'A', createdAt: today,
    tees: { men: { strokeIndex: SI, slope: 128, courseRating: 70.4 }, women: { strokeIndex: SI, slope: 131, courseRating: 74.1 } },
  });
}

const used = async () => (await db.doc(`participants/${UID}`).get()).get('usedRounds');
const roundCount = async () => (await db.collection('rounds').get()).size;

before(async () => { await clear(); });
beforeEach(async () => { await clear(); });

test('submitting takes one credit and saves the round with a handicap snapshot', async () => {
  await seed();
  const { id } = await submit(UID, BODY);
  const round = (await db.doc(`rounds/${id}`).get()).data()!;
  assert.equal(round.status, 'submitted');
  assert.equal(round.tee, 'men');
  assert.equal(round.handicapIndex, 18.4);
  assert.equal(round.courseName, 'Belfry');
  assert.equal(round.playerName, 'Sam Player');
  assert.equal(round.points, undefined); // never stored
  assert.equal(await used(), 1);
});

test('no credit, no round', async () => {
  await seed({ paid: 1, used: 1 });
  await assert.rejects(submit(UID, BODY), /needs a credit/);
  assert.equal(await roundCount(), 0);
  assert.equal(await used(), 1);
});

test('an incomplete profile cannot submit', async () => {
  await seed({ profile: { cdhNumber: '' } });
  await assert.rejects(submit(UID, BODY), /Complete your profile/);
  assert.equal(await used(), 0);
});

test('a round outside the Event Week is refused', async () => {
  await seed();
  await assert.rejects(submit(UID, { ...BODY, datePlayed: daysFromToday(-10).slice(0, 10) }), /Only rounds played from/);
  assert.equal(await used(), 0);
});

test('a 9-hole course is refused', async () => {
  await seed();
  await db.doc('courses/nine').set({ name: 'Nine', holes: 9, pars: PARS.slice(0, 9), checked: true });
  await assert.rejects(submit(UID, { ...BODY, courseId: 'nine' }), /18 holes/);
});

test('a check-in is copied onto the round and can only be used once', async () => {
  await seed({ paid: 2 });
  await db.doc('checkIns/k1').set({ userId: UID, lat: 52.56, lng: -1.73, at: Timestamp.now() });
  const { id } = await submit(UID, { ...BODY, checkInId: 'k1' });
  const round = (await db.doc(`rounds/${id}`).get()).data()!;
  assert.equal(round.checkIn.id, 'k1');
  assert.equal(round.checkIn.lat, 52.56);
  assert.equal((await db.doc('checkIns/k1').get()).get('roundId'), id);

  await assert.rejects(submit(UID, { ...BODY, checkInId: 'k1' }), /already used/);
  assert.equal(await used(), 1); // the failed second submit took no credit
});

test('someone else\'s check-in is refused', async () => {
  await seed();
  await db.doc('checkIns/k2').set({ userId: 'other', lat: 1, lng: 1, at: Timestamp.now() });
  await assert.rejects(submit(UID, { ...BODY, checkInId: 'k2' }), /not yours/);
  assert.equal(await used(), 0);
});

test('rejecting with the credit back returns it; a rejection is final', async () => {
  await seed();
  const { id } = await submit(UID, BODY);
  await review('admin', { roundId: id, decision: 'reject', reason: 'Card photo is blurry', returnCredit: true });
  const round = (await db.doc(`rounds/${id}`).get()).data()!;
  assert.equal(round.status, 'rejected');
  assert.deepEqual(round.rejection, { reason: 'Card photo is blurry', creditReturned: true });
  assert.equal(await used(), 0);
  await assert.rejects(review('admin', { roundId: id, decision: 'approve' }), /rejected/);
});

test('rejecting without the credit keeps it used', async () => {
  await seed();
  const { id } = await submit(UID, BODY);
  await review('admin', { roundId: id, decision: 'reject', reason: 'Card does not match', returnCredit: false });
  assert.equal(await used(), 1);
});

test('a rejection needs a reason', async () => {
  await seed();
  const { id } = await submit(UID, BODY);
  await assert.rejects(review('admin', { roundId: id, decision: 'reject', reason: '' }), /reason/);
});

test('approving, and setting and clearing a handicap override', async () => {
  await seed();
  const { id } = await submit(UID, BODY);
  await review('admin', { roundId: id, decision: 'approve' });
  await review('admin', { roundId: id, decision: 'handicap', handicapOverride: 16.2 });
  let round = (await db.doc(`rounds/${id}`).get()).data()!;
  assert.equal(round.status, 'approved');
  assert.equal(round.reviewedBy, 'admin');
  assert.equal(round.handicapOverride, 16.2);
  await review('admin', { roundId: id, decision: 'handicap', handicapOverride: null });
  round = (await db.doc(`rounds/${id}`).get()).data()!;
  assert.equal(round.handicapOverride, undefined);
  await assert.rejects(review('admin', { roundId: id, decision: 'handicap', handicapOverride: 99 }), /-10 to 54/);
});

test('publishing writes verified players\' best approved rounds, and unpublishing removes them', async () => {
  const { publish, unpublish } = await import('../api/rounds');
  await seed({ paid: 3, profile: { verification: { status: 'verified' } } });
  await db.doc('users/other').set({
    name: 'Una Verified-Not', golfClub: 'Elsewhere', clubPostcode: 'B1 1AA', gender: 'female', handicap: 20,
    cdhNumber: '1000000009', membershipProofUrl: 'https://example.test/p.png',
  });
  const { id: good } = await submit(UID, { ...BODY, strokes: PARS.map((p, i) => (i < 4 ? p : p + 1)) });
  const { id: worse } = await submit(UID, BODY);
  const { id: pending } = await submit(UID, { ...BODY, strokes: PARS });
  await review('admin', { roundId: good, decision: 'approve' });
  await review('admin', { roundId: worse, decision: 'approve' });
  await db.doc('rounds/una').set({
    userId: 'other', courseId: 'belfry', tee: 'women', strokes: PARS, handicapIndex: 20, status: 'approved',
    datePlayed: today, submittedAt: new Date().toISOString(),
  });

  const result = await publish('admin');
  assert.equal(result.count, 1);
  assert.deepEqual(result.unverified, ['Una Verified-Not']);

  const published = (await db.doc('publishedResults/eventWeek').get()).data()!;
  assert.equal(published.rows.length, 1);
  assert.equal(published.rows[0].name, 'Sam Player');
  assert.equal(published.rows[0].position, 1);
  assert.equal(published.rows[0].bestRoundId, undefined);
  // Index 18.4 off slope 128 / rating 70.4 is a playing handicap of 18, so
  // bogey golf is 36; four pars on top make it 40. The pending 54-point
  // card doesn't count.
  assert.equal(published.rows[0].points, 40);
  assert.ok((await db.doc('settings/event').get()).get('resultsPublishedAt'));
  void pending;

  await unpublish();
  assert.equal((await db.doc('publishedResults/eventWeek').get()).exists, false);
  assert.equal((await db.doc('settings/event').get()).get('resultsPublishedAt'), undefined);
});
