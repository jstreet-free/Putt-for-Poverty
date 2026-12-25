import { TeeKey, teeReady } from './tees';
import { Course, Round } from '../types';

// Which courses are keeping rounds from getting points, and by how many: the
// ones an admin should check first.

export interface HeldUp {
  courseId: string;
  rounds: number;
  tees: TeeKey[];        // the Tees those rounds were played from
}

export function heldUpCourses(rounds: Pick<Round, 'courseId' | 'tee' | 'status'>[], courses: Map<string, Course>): Map<string, HeldUp> {
  const held = new Map<string, HeldUp>();
  for (const r of rounds) {
    const course = courses.get(r.courseId);
    if (r.status === 'rejected' || !course || teeReady(course, r.tee)) continue;
    const h = held.get(r.courseId) ?? { courseId: r.courseId, rounds: 0, tees: [] };
    held.set(r.courseId, { ...h, rounds: h.rounds + 1, tees: h.tees.includes(r.tee) ? h.tees : [...h.tees, r.tee] });
  }
  return held;
}
