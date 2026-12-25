import { useMemo } from 'react';
import { useCourses } from './courses';
import { useMyRounds } from './roundsService';
import { scoreRound } from './eventScoring';
import { RankingWeek, inWeek } from './results';
import { Course, Round } from '../types';

// A player's own approved rounds in this event, worked out in their browser
// from data only they can read. Null when there's nobody signed in.

export interface MyTotals {
  rounds: number;
  points: number;
  best: { points: number; round: Round } | null;
}

export function totalsOf(rounds: Round[], courses: Map<string, Course>, week: RankingWeek): MyTotals {
  const totals: MyTotals = { rounds: 0, points: 0, best: null };
  for (const round of rounds) {
    const course = courses.get(round.courseId);
    if (round.status !== 'approved' || !course || !inWeek(round.datePlayed, week)) continue;
    const scored = scoreRound({ ...round, course });
    if (!scored) continue;
    totals.rounds += 1;
    totals.points += scored.total;
    if (!totals.best || scored.total > totals.best.points) totals.best = { points: scored.total, round };
  }
  return totals;
}

export function useMyTotals(uid: string | undefined, week: RankingWeek): MyTotals | null {
  const { rounds } = useMyRounds(uid);
  const { byId, courses } = useCourses();
  const key = week ? `${week.startDay}/${week.endDay}` : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (uid ? totalsOf(rounds, byId, week) : null), [uid, rounds, courses, key]);
}
