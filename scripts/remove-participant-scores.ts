// One-off clean-up for the Event Week: deletes the old `score` from the
// publicly listed participants/{uid} records, so no points are public
// until the results are published (see docs/PLAN-event-week.md, Phase 5).
// The old scores/ records are kept, now readable by admins only.
//
//   npx tsx scripts/remove-participant-scores.ts           # dry run, changes nothing
//   npx tsx scripts/remove-participant-scores.ts --apply   # deletes them
//
// Uses the same credentials as the server (FIREBASE_SERVICE_ACCOUNT_KEY in .env).
import 'dotenv/config';
import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../api/_lib/firebaseAdmin';

const apply = process.argv.includes('--apply');
let found = 0;

const snap = await db.collection('participants').get();
for (const d of snap.docs) {
  if (d.get('score') === undefined) continue;
  found += 1;
  console.log(`participants/${d.id} (${d.get('name') || 'no name'}): remove score ${d.get('score')}`);
  if (apply) await d.ref.update({ score: FieldValue.delete() });
}

console.log(apply
  ? `Removed ${found} score(s).`
  : `${found} score(s) would be removed. Run again with --apply to delete them.`);
