import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { useCourses } from './courses';
import { AppUser, Course, Participant, Round } from '../types';
import { ScoredRound, scoreRound } from './eventScoring';
import { FlagContext, RoundFlag, roundFlags } from './roundFlags';
import { eventReadiness } from './tees';
import { Ranking, buildRanking } from './results';
import { pinnedRoundIds } from './pinnedRounds';

// Everything the admin Event Week tab works from, live: every round, every
// user and participant, the Course List. Admins can read all of it
// (firestore.rules); the event is small enough to hold in memory.

export interface ReviewedRound {
  round: Round;
  course?: Course;
  scored: ScoredRound | null;
  flags: RoundFlag[];
}

export interface EventAdminData {
  loading: boolean;
  rounds: ReviewedRound[];
  byUser: Map<string, ReviewedRound[]>;
  users: Map<string, AppUser>;
  participants: Map<string, Participant>;
  courses: Map<string, Course>;
  pinnedRounds: Set<string>;  // round ids kept on the Rounds map by an admin
  ranking: Ranking;           // everyone, verified or not, as admins see it
}

function useCollection<T>(name: string): { items: T[]; loading: boolean } {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => onSnapshot(collection(db, name), (snap) => {
    setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() } as T)));
    setLoading(false);
  }, () => setLoading(false)), [name]);
  return { items, loading };
}

export function useEventAdminData(): EventAdminData {
  const rounds = useCollection<Round>('rounds');
  const users = useCollection<AppUser>('users');
  const participants = useCollection<Participant>('participants');
  const notes = useCollection<{ id: string; pinnedRounds?: string[] }>('adminNotes');
  const pinnedRounds = useMemo(() => pinnedRoundIds(notes.items), [notes.items]);
  const { byId: courses, loading: coursesLoading } = useCourses();

  return useMemo(() => {
    const userMap = new Map(users.items.map((u) => [u.id, u]));
    const courseInfo: FlagContext['courses'] = new Map(
      [...courses].map(([id, c]) => [id, { lat: c.lat, lng: c.lng, ready: eventReadiness(c).ready }]),
    );
    const players = users.items.map((u) => ({ userId: u.id, name: u.name || '', cdhNumber: u.cdhNumber }));
    const flagRounds = rounds.items.map((r) => ({ ...r, points: null as number | null }));

    const reviewed: ReviewedRound[] = rounds.items.map((round) => {
      const course = courses.get(round.courseId);
      const scored = course
        ? scoreRound({ strokes: round.strokes, handicapIndex: round.handicapIndex, handicapOverride: round.handicapOverride, course, tee: round.tee })
        : null;
      const user = userMap.get(round.userId);
      const home = typeof user?.clubLat === 'number' && typeof user?.clubLng === 'number' ? { lat: user.clubLat, lng: user.clubLng } : null;
      const flags = roundFlags({ ...round, points: scored?.total ?? null }, { home, courses: courseInfo, players, rounds: flagRounds });
      return { round, course, scored, flags };
    });

    const byUser = new Map<string, ReviewedRound[]>();
    for (const r of reviewed) byUser.set(r.round.userId, [...(byUser.get(r.round.userId) ?? []), r]);
    for (const list of byUser.values()) list.sort((a, b) => b.round.datePlayed.localeCompare(a.round.datePlayed));

    return {
      loading: rounds.loading || users.loading || participants.loading || coursesLoading,
      rounds: reviewed,
      byUser,
      users: userMap,
      participants: new Map(participants.items.map((p) => [p.id, p])),
      courses,
      pinnedRounds,
      ranking: buildRanking({ rounds: rounds.items, players: userMap, courses, verifiedOnly: false }),
    };
  }, [rounds.items, users.items, participants.items, courses, pinnedRounds, rounds.loading, users.loading, participants.loading, coursesLoading]);
}

// An admin's free-text note about a player (adminNotes/{uid}, admin only).
export function useAdminNote(uid: string): string | null {
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => onSnapshot(doc(db, 'adminNotes', uid), (snap) => setNote(snap.data()?.text ?? ''), () => setNote('')), [uid]);
  return note;
}

export function saveAdminNote(uid: string, text: string) {
  return setDoc(doc(db, 'adminNotes', uid), {
    text,
    updatedBy: auth.currentUser?.uid ?? '',
    updatedAt: new Date().toISOString(),
  }, { merge: true }); // the same record holds given rounds (adjustRounds.ts) and pinned ones (pinnedRounds.ts)
}
