import { useEffect, useState } from 'react';
import { doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db } from './firebase';
import type { Boards, Move, Progress } from './board';

// The two public leaderboards and a player's own progress, as
// api/_lib/boardStore.ts writes them.

export function useBoards(): { boards: Boards; loading: boolean; failed: boolean } {
  const [state, setState] = useState<{ boards: Boards; loading: boolean; failed: boolean }>({ boards: { main: [], fun: [] }, loading: true, failed: false });
  useEffect(() => onSnapshot(doc(db, 'leaderboards', 'current'),
    (snap) => setState({ boards: { main: [], fun: [], ...snap.data() } as Boards, loading: false, failed: false }),
    () => setState((s) => ({ ...s, loading: false, failed: true }))), []);
  return state;
}

export function useProgress(uid: string | undefined): Progress | null {
  const [progress, setProgress] = useState<Progress | null>(null);
  useEffect(() => {
    if (!uid) { setProgress(null); return; }
    return onSnapshot(doc(db, 'playerProgress', uid), (snap) => setProgress(snap.exists() ? (snap.data() as Progress) : null), () => setProgress(null));
  }, [uid]);
  return progress;
}

export function markMoveSeen(uid: string, move: Move): Promise<void> {
  return updateDoc(doc(db, 'playerProgress', uid), { seenAt: move.at });
}
