import { useEffect, useState } from 'react';
import { addDoc, collection, onSnapshot, query, serverTimestamp, where } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, db, storage } from './firebase';
import { CheckIn, Round } from '../types';
import type { TeeData } from './tees';

// Event Week rounds, client side. A player reads their own rounds and
// check-ins straight from Firestore; submitting goes through POST
// /api/rounds, which takes the credit (firestore.rules lets no client write
// a round).

export function useMyRounds(uid: string | undefined): { rounds: Round[]; loading: boolean } {
  const [rounds, setRounds] = useState<Round[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!uid) return;
    // Filtered on userId only (no index needed); sorted here.
    return onSnapshot(query(collection(db, 'rounds'), where('userId', '==', uid)), (snap) => {
      setRounds(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Round))
        .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)));
      setLoading(false);
    }, () => setLoading(false));
  }, [uid]);
  return { rounds, loading };
}

export function useMyCheckIns(uid: string | undefined): CheckIn[] {
  const [checkIns, setCheckIns] = useState<CheckIn[]>([]);
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(query(collection(db, 'checkIns'), where('userId', '==', uid)), (snap) => {
      setCheckIns(snap.docs
        .map((d) => {
          const data = d.data();
          // Just written, the server's time hasn't come back yet.
          const at = data.at?.toDate ? data.at.toDate().toISOString() : new Date().toISOString();
          return { id: d.id, ...data, at } as CheckIn;
        })
        .sort((a, b) => b.at.localeCompare(a.at)));
    });
  }, [uid]);
  return checkIns;
}

// "I'm teeing off": records where the phone is, at the server's time.
export function checkInHere(uid: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error("This browser can't share your location."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await addDoc(collection(db, 'checkIns'), {
            userId: uid,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: Math.round(pos.coords.accuracy),
            at: serverTimestamp(),
          });
          resolve();
        } catch (err) {
          reject(err);
        }
      },
      (err) => reject(new Error(err.code === err.PERMISSION_DENIED
        ? 'Location access is off. Allow it for this site in your browser settings, then try again.'
        : "Couldn't get your location. Try again in a moment.")),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  });
}

// The day a check-in happened on the player's own clock, YYYY-MM-DD.
export function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function todayLocal(): string {
  return localDay(new Date().toISOString());
}

// Phone photos are large; a scorecard is readable at 2000px. Shrinks to a
// JPEG under the Storage limit. Falls back to the original if the browser
// can't decode it.
async function shrinkImage(file: File, maxSide = 2000, quality = 0.85): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    return blob ?? file;
  } catch {
    return file;
  }
}

// Uploads a round picture to the player's own folder (storage.rules) and
// returns its URL, which /api/rounds checks is theirs.
export async function uploadRoundImage(uid: string, kind: 'card' | 'igolf', file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choose a photo or screenshot (an image file).');
  const blob = await shrinkImage(file);
  const folder = kind === 'card' ? 'round-cards' : 'round-igolf';
  const fileRef = ref(storage, `${folder}/${uid}/${Date.now()}-${kind}.jpg`);
  await uploadBytes(fileRef, blob, { contentType: blob.type || 'image/jpeg' });
  return getDownloadURL(fileRef);
}

export interface RoundInput {
  courseId: string;
  datePlayed: string;
  strokes: (number | null)[];
  cardPhotoUrl: string;
  markerName: string;
  markerCdh?: string;
  igolfScreenshotUrl?: string;
  checkInId?: string;
  courseDetails?: TeeData;
  submissionId?: string;
}

async function roundsApi<T>(body: Record<string, unknown>, failure: string): Promise<T> {
  const idToken = await auth.currentUser?.getIdToken();
  let res: Response;
  try {
    res = await fetch('/api/rounds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}) },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Couldn't reach the site. Check your signal and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${failure} (${res.status}).`);
  return data as T;
}

// Admin only (the server checks).
export function reviewRound(input:
  | { roundId: string; decision: 'approve' }
  | { roundId: string; decision: 'fix'; reason: string }
  | { roundId: string; decision: 'reject'; reason: string; returnCredit: boolean }
  | { roundId: string; decision: 'handicap'; handicapOverride: number | null }) {
  return roundsApi<{ ok: true }>({ action: 'review', ...input }, 'Could not save the review');
}

export function publishResults() {
  return roundsApi<{ publishedAt: string; count: number; unverified: string[] }>({ action: 'publish' }, 'Could not publish');
}

export function unpublishResults() {
  return roundsApi<{ ok: true }>({ action: 'unpublish' }, 'Could not unpublish');
}

export function submitRound(input: RoundInput) {
  return roundsApi<{ id: string }>({ action: 'submit', ...input }, 'Could not submit the round');
}

// Sends back a round an admin asked the player to fix. No credit is taken.
export function resubmitRound(roundId: string, input: RoundInput) {
  return roundsApi<{ id: string }>({ action: 'resubmit', roundId, ...input }, 'Could not send the round back');
}

// Admin only. Works the leaderboards out again after something they depend
// on changed (a course, the dates, a player). The change itself is already
// saved, so a failure here only delays the boards until the next decision.
export async function refreshLeaderboards(): Promise<void> {
  try { await roundsApi({ action: 'rebuild' }, 'Could not refresh the leaderboards'); } catch (err) { console.error(err); }
}

// Admin only. Emails the player what was just decided about their details.
export async function tellVerification(userId: string): Promise<void> {
  try { await roundsApi({ action: 'verification', userId }, 'Could not tell the player'); } catch (err) { console.error(err); }
}
