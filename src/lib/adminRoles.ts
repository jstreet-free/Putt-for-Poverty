import { doc, getDoc, writeBatch } from 'firebase/firestore';
import { db } from './firebase';

// A person counts as an admin (in firestore.rules and api/_lib/admin.ts) if
// EITHER their users doc OR their participants doc says role 'admin'. So a
// role change has to be written to both, or removing an admin leaves them
// one through the other doc.
export async function setUserRole(uid: string, role: 'admin' | 'user'): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid), { role }, { merge: true });
  const participantRef = doc(db, 'participants', uid);
  if ((await getDoc(participantRef)).exists()) {
    batch.update(participantRef, { role });
  }
  await batch.commit();
}
