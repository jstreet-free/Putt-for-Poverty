import { doc, getDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { auth, db } from './firebase';
import { Verification } from './profile';
import { refreshLeaderboards, tellVerification } from './roundsService';

// An admin verifying or rejecting a player (CONTEXT.md: Verified,
// Verification Rejection). Used by the user directory and the Event Week
// player panel. firestore.rules lets only admins write `verification`.

export interface VerifiablePlayer {
  id: string;
  name?: string;
  golfClub?: string;
  handicap?: number;
  avatarUrl?: string;
  role?: string;
}

// Verifying also makes sure the player is on the Players List, and moves
// any rounds they paid for before they had a participant record
// (pendingPaidRounds, set by /api/verify-payment) onto it.
export async function verifyPlayer(u: VerifiablePlayer): Promise<{ verification: Verification; paidRounds: number }> {
  const userRef = doc(db, 'users', u.id);
  const partRef = doc(db, 'participants', u.id);
  const [userSnap, partSnap] = await Promise.all([getDoc(userRef), getDoc(partRef)]);
  const pending = userSnap.data()?.pendingPaidRounds || 0;
  const handicap = userSnap.data()?.handicap;
  const verification: Verification = {
    status: 'verified',
    // The figure being checked now: a later change is flagged on their rounds.
    ...(typeof handicap === 'number' ? { handicap } : {}),
    reviewedBy: auth.currentUser?.uid || '',
    reviewedAt: new Date().toISOString(),
  };

  const batch = writeBatch(db);
  batch.update(userRef, { verification, ...(pending ? { pendingPaidRounds: 0 } : {}) });
  if (!partSnap.exists()) {
    // Public fields only: participant docs are publicly listed.
    batch.set(partRef, {
      userId: u.id,
      name: u.name || '',
      golfClub: u.golfClub || '',
      handicap: u.handicap ?? 0,
      avatarUrl: u.avatarUrl || '',
      role: u.role === 'admin' ? 'admin' : 'user',
      paidRounds: pending,
      usedRounds: 0,
      updatedAt: new Date().toISOString(),
    });
  } else if (pending) {
    batch.update(partRef, { paidRounds: (partSnap.data()?.paidRounds || 0) + pending, updatedAt: new Date().toISOString() });
  }
  await batch.commit();
  void tellVerification(u.id);
  return { verification, paidRounds: (partSnap.data()?.paidRounds || 0) + pending };
}

export async function rejectPlayer(id: string, reason: string): Promise<Verification> {
  const verification: Verification = {
    status: 'rejected',
    reason: reason.trim(),
    reviewedBy: auth.currentUser?.uid || '',
    reviewedAt: new Date().toISOString(),
  };
  await updateDoc(doc(db, 'users', id), { verification });
  void tellVerification(id);
  return verification;
}

// A Verified player changed their handicap index and an admin has checked the
// new one: their rounds played off it are no longer flagged.
export async function acceptHandicap(id: string, handicap: number): Promise<void> {
  await updateDoc(doc(db, 'users', id), { 'verification.handicap': handicap });
  void refreshLeaderboards();
}
