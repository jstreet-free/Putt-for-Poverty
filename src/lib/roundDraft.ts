import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { Round } from '../types';
import { RoundDraft, Saved, draftOfRound, newDraft, parseDraft } from './draft';

// The round a player is filling in, kept on this phone and on their account
// (roundDrafts/{uid}) so nothing is lost to a dead battery or a lost signal.
// It never uses a credit: only sending it does (/api/rounds).

function readLocal(key: string): Saved | null {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}

function writeLocal(key: string, saved: Saved) {
  try { localStorage.setItem(key, JSON.stringify(saved)); } catch { /* private mode or full: the account copy remains */ }
}

const SAVE_AFTER_MS = 1200;
const LOAD_WAIT_MS = 4000;

// With a round to fix, the draft starts from it and stays on this phone:
// the account's one slot is for a new round.
export function useRoundDraft(uid: string, fixing: Round | null) {
  const key = fixing ? `pfp-round-fix-${uid}-${fixing.id}-${fixing.fix?.at ?? ''}` : `pfp-round-draft-${uid}`;
  const [draft, setDraft] = useState<RoundDraft | null>(() => parseDraft(readLocal(key)) ?? (fixing ? draftOfRound(fixing) : null));
  const [ready, setReady] = useState(!!fixing);
  const changedAt = useRef(readLocal(key)?.updatedAt ?? '');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<Saved | null>(null);

  const pushToAccount = useCallback(() => {
    clearTimeout(timer.current);
    const saved = pending.current;
    pending.current = null;
    // Firestore holds on to it and sends it when the signal is back.
    if (saved) setDoc(doc(db, 'roundDrafts', uid), saved).catch(() => {});
  }, [uid]);

  // The account may have a newer copy, from another phone.
  useEffect(() => {
    if (fixing) return;
    let live = true;
    const wait = setTimeout(() => live && setReady(true), LOAD_WAIT_MS); // no signal: use this phone's copy
    getDoc(doc(db, 'roundDrafts', uid)).then((snap) => {
      const remote = snap.exists() ? (snap.data() as Saved) : null;
      if (!live || !remote || remote.updatedAt <= changedAt.current) return;
      changedAt.current = remote.updatedAt;
      writeLocal(key, remote);
      setDraft(parseDraft(remote));
    }).catch(() => {}).finally(() => { clearTimeout(wait); if (live) setReady(true); });
    return () => { live = false; clearTimeout(wait); };
  }, [uid, key, !!fixing]);

  // Leaving the page or putting the phone away saves straight away.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') pushToAccount(); };
    document.addEventListener('visibilitychange', onHide);
    return () => { document.removeEventListener('visibilitychange', onHide); pushToAccount(); };
  }, [pushToAccount]);

  const save = useCallback((next: RoundDraft | null) => {
    const saved: Saved = { data: next ? JSON.stringify(next) : '', updatedAt: new Date().toISOString() };
    changedAt.current = saved.updatedAt;
    writeLocal(key, saved);
    if (fixing) return;
    pending.current = saved;
    clearTimeout(timer.current);
    timer.current = setTimeout(pushToAccount, next ? SAVE_AFTER_MS : 0);
  }, [key, !!fixing, pushToAccount]);

  const latest = useRef(draft);
  latest.current = draft;
  const update = useCallback((changes: Partial<RoundDraft>) => {
    if (!latest.current) return;
    const next = { ...latest.current, ...changes };
    latest.current = next;
    setDraft(next);
    save(next);
  }, [save]);

  const start = useCallback((datePlayed: string) => {
    const next = newDraft(datePlayed);
    latest.current = next;
    setDraft(next);
    save(next);
  }, [save]);

  const clear = useCallback(() => {
    latest.current = null;
    setDraft(null);
    save(null);
  }, [save]);

  return { draft, ready, update, start, clear };
}
