import { Firestore, arrayRemove, arrayUnion, doc, setDoc } from 'firebase/firestore';

// Rounds an admin has pinned stay on the Rounds map even when they aren't
// the player's Best Round. Kept on adminNotes/{uid}, which only admins can
// read or write, so every admin sees the same pins and players see none.
export function setRoundPinned(db: Firestore, uid: string, roundId: string, pinned: boolean): Promise<void> {
  return setDoc(doc(db, 'adminNotes', uid), { pinnedRounds: pinned ? arrayUnion(roundId) : arrayRemove(roundId) }, { merge: true });
}

export function pinnedRoundIds(notes: { pinnedRounds?: unknown }[]): Set<string> {
  return new Set(notes.flatMap((n) => (Array.isArray(n.pinnedRounds) ? n.pinnedRounds.filter((id) => typeof id === 'string') : [])));
}
