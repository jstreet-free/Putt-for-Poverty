// One-off migration: moves private details off the publicly listed
// participants/{uid} docs onto the private users/{uid} doc.
//
//   npx tsx scripts/move-private-participant-fields.ts           # dry run, changes nothing
//   npx tsx scripts/move-private-participant-fields.ts --apply   # does it
//
// Uses the same credentials as the server (FIREBASE_SERVICE_ACCOUNT_KEY in
// .env). A field already on the users doc is kept as it is; the
// participant's copy is only removed.
import 'dotenv/config';
import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../api/_lib/firebaseAdmin';

const PRIVATE_FIELDS = [
  'email', 'emailLower', 'location',
  'membershipProofUrl', 'membershipProofFileName', 'membershipProofUploadedAt',
];

const apply = process.argv.includes('--apply');
const participants = await db.collection('participants').get();
let changed = 0;

for (const p of participants.docs) {
  const data = p.data();
  const present = PRIVATE_FIELDS.filter((f) => data[f] !== undefined);
  if (present.length === 0) continue;
  changed += 1;

  const userRef = db.collection('users').doc(p.id);
  const user = (await userRef.get()).data() || {};
  const toCopy = Object.fromEntries(present.filter((f) => user[f] === undefined || user[f] === '').map((f) => [f, data[f]]));
  console.log(`${p.id} (${data.name || 'no name'}): remove ${present.join(', ')}${Object.keys(toCopy).length ? `; copy to users: ${Object.keys(toCopy).join(', ')}` : ''}`);

  if (apply) {
    const batch = db.batch();
    if (Object.keys(toCopy).length) batch.set(userRef, toCopy, { merge: true });
    batch.update(p.ref, Object.fromEntries(present.map((f) => [f, FieldValue.delete()])));
    await batch.commit();
  }
}

console.log(`${changed} of ${participants.size} participant records ${apply ? 'updated' : 'would be updated (dry run, add --apply)'}.`);
process.exit(0);
