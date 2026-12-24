// adjustRounds against the emulator with the real firestore.rules.
// Run with npm run test:emulator.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RulesTestEnvironment, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { adjustRounds } from '../src/lib/adjustRounds';

let env: RulesTestEnvironment;
const as = (uid: string) => env.authenticatedContext(uid).firestore() as any;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-putt-give',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as any;
    await setDoc(doc(db, 'users/boss'), { role: 'admin' });
    await setDoc(doc(db, 'users/pat'), { name: 'Pat' });
    await setDoc(doc(db, 'participants/pat'), { userId: 'pat', name: 'Pat', golfClub: 'C', handicap: 9, paidRounds: 1, usedRounds: 1 });
    await setDoc(doc(db, 'users/newbie'), { name: 'New' });
    await setDoc(doc(db, 'adminNotes/pat'), { text: 'Spoke to club' });
  });
});

test('an admin adds rounds, and the log keeps the existing note', async () => {
  const db = as('boss');
  assert.equal(await adjustRounds(db, 'pat', 2, 'boss'), 'participant');
  await adjustRounds(db, 'pat', 1, 'boss');
  const p = (await getDoc(doc(db, 'participants/pat'))).data()!;
  assert.equal(p.paidRounds, 4);
  assert.equal(p.usedRounds, 1);
  const note = (await getDoc(doc(db, 'adminNotes/pat'))).data()!;
  assert.equal(note.text, 'Spoke to club');
  assert.equal(note.givenRounds, 3);
  assert.deepEqual(note.givenLog.map((l: any) => [l.rounds, l.by]), [[2, 'boss'], [1, 'boss']]);
});

test('before the player has a participant record, the rounds wait on their user record', async () => {
  const db = as('boss');
  assert.equal(await adjustRounds(db, 'newbie', 2, 'boss'), 'pending');
  assert.equal((await getDoc(doc(db, 'users/newbie'))).data()!.pendingPaidRounds, 2);
});

test('a player cannot give themselves rounds', async () => {
  await assert.rejects(adjustRounds(as('pat'), 'pat', 1, 'pat'));
  await assert.rejects(adjustRounds(as('newbie'), 'newbie', 1, 'newbie'));
  assert.equal((await getDoc(doc(as('boss'), 'participants/pat'))).data()!.paidRounds, 1);
});

test('a deleted player or a bad count is refused', async () => {
  await assert.rejects(adjustRounds(as('boss'), 'gone', 1, 'boss'), /no longer exists/);
  await assert.rejects(adjustRounds(as('boss'), 'pat', 0, 'boss'), /between 1 and 20/);
});

test('an admin takes back unused rounds only', async () => {
  const db = as('boss');
  await adjustRounds(db, 'pat', 2, 'boss');
  await adjustRounds(db, 'pat', -1, 'boss');
  await assert.rejects(adjustRounds(db, 'pat', -2, 'boss'), /Only 1 unused/);
  const p = (await getDoc(doc(db, 'participants/pat'))).data()!;
  assert.deepEqual([p.paidRounds, p.usedRounds], [2, 1]);
  const note = (await getDoc(doc(db, 'adminNotes/pat'))).data()!;
  assert.equal(note.givenRounds, 1);
  assert.deepEqual(note.givenLog.map((l: any) => l.rounds), [2, -1]);
});

test('waiting rounds can be taken back too, but not below zero', async () => {
  const db = as('boss');
  await adjustRounds(db, 'newbie', 2, 'boss');
  assert.equal(await adjustRounds(db, 'newbie', -2, 'boss'), 'pending');
  await assert.rejects(adjustRounds(db, 'newbie', -1, 'boss'), /Only 0 unused/);
  assert.equal((await getDoc(doc(db, 'users/newbie'))).data()!.pendingPaidRounds, 0);
});

test('a player cannot take rounds from anyone', async () => {
  await adjustRounds(as('boss'), 'pat', 2, 'boss');
  await assert.rejects(adjustRounds(as('newbie'), 'pat', -1, 'newbie'));
  await assert.rejects(adjustRounds(as('pat'), 'pat', -1, 'pat'));
  assert.equal((await getDoc(doc(as('boss'), 'participants/pat'))).data()!.paidRounds, 3);
});
