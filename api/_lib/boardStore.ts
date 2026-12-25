import { db } from './firebaseAdmin.js';
import { BoardPlayer, BoardRound, Progress, Standing, buildBoards } from './leaderboard.js';
import { eventWindow } from './roundRules.js';
import { CourseLike } from './tees.js';

// Reads what the leaderboards depend on, works them out, and saves:
//   leaderboards/current   public: both boards
//   boardState/current     admins only: standings, to compare with next time
//   playerProgress/{uid}   the player's own: badges and their latest move
// Run after anything that can change a place. All in one transaction, so two
// admins approving at once can't leave an old board behind.
export async function rebuildBoards(): Promise<{ players: number }> {
  return db.runTransaction(async (tx) => {
    const boardRef = db.doc('leaderboards/current');
    const stateRef = db.doc('boardState/current');
    const [settingsSnap, stateSnap, roundSnaps, userSnaps, courseSnaps, progressSnaps] = await Promise.all([
      tx.get(db.doc('settings/event')),
      tx.get(stateRef),
      tx.get(db.collection('rounds').where('status', '==', 'approved')),
      tx.get(db.collection('users')),
      tx.get(db.collection('courses')),
      tx.get(db.collection('playerProgress')),
    ]);
    const week = eventWindow(settingsSnap.data());
    // A new event starts from an empty board; moving the last day doesn't.
    const eventKey = week?.startDay ?? '';
    const previous = stateSnap.get('eventKey') === eventKey
      ? (stateSnap.get('standings') as Record<string, Standing>) ?? {}
      : {};
    const now = new Date().toISOString();

    const { boards, standings, progress } = buildBoards({
      rounds: roundSnaps.docs.map((d) => ({ id: d.id, ...d.data() } as BoardRound)),
      players: new Map(userSnaps.docs.map((d) => [d.id, d.data() as BoardPlayer])),
      courses: new Map(courseSnaps.docs.map((d) => [d.id, d.data() as CourseLike])),
      week,
      previous,
      progress: new Map(progressSnaps.docs.map((d) => [d.id, d.data() as Progress])),
      now,
    });

    tx.set(boardRef, { ...boards, updatedAt: now });
    tx.set(stateRef, { eventKey, standings, updatedAt: now });
    // mergeFields replaces each field whole (a lost badge goes) and leaves
    // the player's own seenAt alone.
    for (const [uid, p] of progress) {
      tx.set(db.doc(`playerProgress/${uid}`), p as FirebaseFirestore.DocumentData, { mergeFields: Object.keys(p) });
    }
    return { players: boards.main.length };
  });
}

// The same, after a decision that has already been saved: a board that
// couldn't be rebuilt must not make the decision look as if it failed.
export async function refreshBoards(): Promise<void> {
  try { await rebuildBoards(); } catch (err) { console.error('Leaderboards were not rebuilt', err); }
}
