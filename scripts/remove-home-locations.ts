// One-off clean-up for the Event Week: deletes the home locations players
// gave before the profile asked for a club postcode instead. The site no
// longer uses them, so they shouldn't be kept (see docs/PLAN-event-week.md).
//
//   npx tsx scripts/remove-home-locations.ts           # dry run, changes nothing
//   npx tsx scripts/remove-home-locations.ts --apply   # deletes them
//
// Uses the same credentials as the server (FIREBASE_SERVICE_ACCOUNT_KEY in
// .env). Removes `location` from users/{uid} and from the older
// participants/{uid} copies, and `currentLocation`, a phone position an old
// version of the site left on public records; nothing else is touched.
import 'dotenv/config';
import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../api/_lib/firebaseAdmin';

const apply = process.argv.includes('--apply');
let found = 0;

for (const collection of ['users', 'participants']) {
  const snap = await db.collection(collection).get();
  for (const d of snap.docs) {
    const fields = ['location', 'currentLocation'].filter((f) => d.get(f) !== undefined);
    if (!fields.length) continue;
    found += 1;
    console.log(`${collection}/${d.id} (${d.get('name') || 'no name'}): remove ${fields.join(' and ')}`);
    if (apply) await d.ref.update(Object.fromEntries(fields.map((f) => [f, FieldValue.delete()])));
  }
}

console.log(apply
  ? `Removed the location from ${found} record(s).`
  : `${found} record(s) would have a location removed. Run again with --apply to delete them.`);
