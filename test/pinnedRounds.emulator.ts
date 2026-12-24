// Pinning rounds against the emulator with the real firestore.rules.
// Run with npm run test:emulator.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RulesTestEnvironment, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { setRoundPinned } from '../src/lib/pinnedRounds';

let env: RulesTestEnvironment;
const as = (uid: string) => env.authenticatedContext(uid).firestore() as any;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-putt-pins',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as any;
    await setDoc(doc(db, 'users/boss'), { role: 'admin' });
    await setDoc(doc(db, 'adminNotes/pat'), { text: 'A note', givenRounds: 2 });
  });
});
after(() => env.cleanup());

test('an admin pins and unpins rounds, keeping the rest of the record', async () => {
  const db = as('boss');
  await setRoundPinned(db, 'pat', 'r1', true);
  await setRoundPinned(db, 'pat', 'r2', true);
  await setRoundPinned(db, 'pat', 'r2', true);
  await setRoundPinned(db, 'pat', 'r1', false);
  assert.deepEqual((await getDoc(doc(db, 'adminNotes/pat'))).data(), { text: 'A note', givenRounds: 2, pinnedRounds: ['r2'] });
});

test('a player cannot pin a round or see the pins', async () => {
  await assert.rejects(setRoundPinned(as('pat'), 'pat', 'r1', true));
  await assert.rejects(getDoc(doc(as('pat'), 'adminNotes/pat')));
});
