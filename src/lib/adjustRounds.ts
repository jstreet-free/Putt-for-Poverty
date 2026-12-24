import { Firestore, arrayUnion, doc, increment, runTransaction } from 'firebase/firestore';

// An admin adding or taking back a player's credits by hand (CONTEXT.md:
// Given Credit).
//
// The credits live where a card payment's would: on the participant record,
// or, before the player has one, users/{uid}.pendingPaidRounds, which moves
// across when they're verified. The same transaction logs who changed what
// on adminNotes/{uid}, which only admins can read, so given rounds can be
// left out of the money raised. firestore.rules refuses all of these writes
// from anyone but an admin.

export const MAX_ROUNDS_AT_ONCE = 20;

export function parseRoundCount(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const n = Number(value);
  return n >= 1 && n <= MAX_ROUNDS_AT_ONCE ? n : null;
}

// A problem worth telling the admin about in its own words.
export class RoundsError extends Error {}

// Adds `change` rounds, or takes them back when it's negative. Only unused
// rounds can be taken back. Taking back a round the player paid for refunds
// nothing, so givenRounds can go below zero: the money stays counted.
export async function adjustRounds(db: Firestore, uid: string, change: number, adminUid: string): Promise<'participant' | 'pending'> {
  if (parseRoundCount(String(Math.abs(change))) === null) throw new RoundsError(`Choose between 1 and ${MAX_ROUNDS_AT_ONCE} rounds at a time.`);
  const participantRef = doc(db, 'participants', uid);
  const userRef = doc(db, 'users', uid);

  return runTransaction(db, async (tx) => {
    const participant = await tx.get(participantRef);
    const user = await tx.get(userRef);
    if (!participant.exists() && !user.exists()) throw new RoundsError('This player no longer exists.');

    const unused = participant.exists()
      ? (participant.data().paidRounds || 0) - (participant.data().usedRounds || 0)
      : user.data()?.pendingPaidRounds || 0;
    if (change < 0 && unused < -change) {
      throw new RoundsError(`Only ${Math.max(0, unused)} unused to take back. The player may have just used one.`);
    }

    const now = new Date().toISOString();
    if (participant.exists()) tx.update(participantRef, { paidRounds: increment(change), updatedAt: now });
    else tx.update(userRef, { pendingPaidRounds: increment(change), updatedAt: now });
    tx.set(doc(db, 'adminNotes', uid), {
      givenRounds: increment(change),
      givenLog: arrayUnion({ rounds: change, by: adminUid, at: now }),
    }, { merge: true });
    return participant.exists() ? 'participant' : 'pending';
  });
}

// Rounds players paid for themselves. Counted per player, so a deleted
// player's old notes can't take anything off the total.
export function roundsBought(participants: { id: string; paidRounds?: number }[], given: Map<string, number>): number {
  return participants.reduce((sum, p) => sum + Math.max(0, (p.paidRounds || 0) - (given.get(p.id) || 0)), 0);
}
