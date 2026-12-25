import { distanceM } from './courseMath';

// Round Flags (CONTEXT.md): automatic reasons for an admin to look harder at
// a round. A flag never rejects a round; it puts it first in the approval
// queue with a sentence saying why. Pure, so admins' screens can work them
// out from data they can already read.

export const FAR_FROM_HOME_MILES = 50;
export const CHECK_IN_MAX_MILES = 1;
export const HIGH_SCORE_POINTS = 42;
// Further than this per day between two rounds means one of them is wrong.
// A long day's drive; flying to a round abroad and back is worth a look.
export const MAX_TRAVEL_MILES_PER_DAY = 600;

const METRES_PER_MILE = 1609.344;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export type FlagCode =
  | 'far-from-home'        // 1
  | 'same-day'             // 2
  | 'impossible-travel'    // 2
  | 'no-check-in'          // 3
  | 'check-in-far'         // 3
  | 'check-in-wrong-day'   // 3
  | 'high-score'           // 4
  | 'no-igolf'             // 5
  | 'course-not-ready'     // 6
  | 'marker-mismatch'      // 7
  | 'self-marked'          // 7
  | 'handicap-changed';    // 8

export interface RoundFlag {
  code: FlagCode;
  message: string;
}

export interface Point { lat: number; lng: number }

export interface FlagRound {
  id: string;
  userId: string;
  courseId: string;
  datePlayed: string;               // YYYY-MM-DD, the day the card says
  checkIn?: (Point & { at: string }) | null;
  igolfScreenshotUrl?: string;
  markerName: string;
  markerCdh?: string;
  handicapIndex?: number;           // what the round is scored with
  verifiedHandicap?: number;        // what an admin had accepted when it was sent
  handicapOverride?: number;        // an admin's figure for this round
  scorable?: boolean;               // the Tee played is ready to score
  points?: number | null;           // Stableford total; null when not scorable yet
}

export interface FlagContext {
  home: Point | null;                                      // the player's Home Club
  verifiedHandicap?: number | null;                        // the player's handicap an admin accepted
  courses: Map<string, Partial<Point> & { ready: boolean }>;
  players: { userId: string; name: string; cdhNumber?: string }[];
  rounds: FlagRound[];                                     // everyone's rounds in the event
}

function miles(a: Point, b: Point): number {
  return distanceM(a, b) / METRES_PER_MILE;
}

function pointOf(p: Partial<Point> | undefined): Point | null {
  return p && typeof p.lat === 'number' && typeof p.lng === 'number' ? { lat: p.lat, lng: p.lng } : null;
}

function dayStart(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

function sameName(a: string, b: string): boolean {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  return norm(a) !== '' && norm(a) === norm(b);
}

export function roundFlags(round: FlagRound, ctx: FlagContext): RoundFlag[] {
  const flags: RoundFlag[] = [];
  const course = ctx.courses.get(round.courseId);
  const coursePoint = pointOf(course);

  // 1. Far from the Home Club.
  if (ctx.home && coursePoint) {
    const d = miles(ctx.home, coursePoint);
    if (d > FAR_FROM_HOME_MILES) {
      flags.push({ code: 'far-from-home', message: `Played ${Math.round(d)} miles from their home club.` });
    }
  }

  // 2. Same day, or too far apart to travel between.
  const mine = ctx.rounds.filter((r) => r.userId === round.userId && r.id !== round.id);
  const sameDay = mine.filter((r) => r.datePlayed === round.datePlayed);
  if (sameDay.length) {
    flags.push({ code: 'same-day', message: `Another round on the same day (${round.datePlayed}).` });
  }
  if (coursePoint) {
    for (const other of mine) {
      if (other.datePlayed === round.datePlayed) continue;
      const otherPoint = pointOf(ctx.courses.get(other.courseId));
      if (!otherPoint) continue;
      const days = Math.abs(dayStart(other.datePlayed) - dayStart(round.datePlayed)) / DAY_MS;
      const d = miles(coursePoint, otherPoint);
      if (d > MAX_TRAVEL_MILES_PER_DAY * days) {
        flags.push({
          code: 'impossible-travel',
          message: `Another round ${Math.round(d)} miles away ${days === 1 ? 'the day before or after' : `${days} days apart`} (${other.datePlayed}).`,
        });
        break;
      }
    }
  }

  // 3. Check-in.
  if (!round.checkIn) {
    flags.push({ code: 'no-check-in', message: 'No check-in at the course.' });
  } else {
    // Any time zone's version of the day played: UTC-12 to UTC+14.
    const at = Date.parse(round.checkIn.at);
    const start = dayStart(round.datePlayed);
    if (!(at >= start - 14 * HOUR_MS && at < start + DAY_MS + 12 * HOUR_MS)) {
      flags.push({ code: 'check-in-wrong-day', message: `Checked in on ${round.checkIn.at.slice(0, 10)}, not the day played.` });
    } else if (coursePoint) {
      const d = miles(round.checkIn, coursePoint);
      if (d > CHECK_IN_MAX_MILES) {
        flags.push({ code: 'check-in-far', message: `Checked in ${d < 10 ? d.toFixed(1) : Math.round(d)} miles from the course.` });
      }
    }
  }

  // 4. A score far better than the handicap suggests.
  if (typeof round.points === 'number' && round.points > HIGH_SCORE_POINTS) {
    flags.push({ code: 'high-score', message: `${round.points} Stableford points: more than ${HIGH_SCORE_POINTS}.` });
  }

  // 5. No England Golf record of the round.
  if (!round.igolfScreenshotUrl) {
    flags.push({ code: 'no-igolf', message: 'No My England Golf screenshot of this round.' });
  }

  // 6. The Tee played isn't ready, so the round can't be scored yet.
  if (!(round.scorable ?? course?.ready)) {
    flags.push({ code: 'course-not-ready', message: "No points yet: check this course and its tees under Courses." });
  }

  // 7. The Marker.
  const self = ctx.players.find((p) => p.userId === round.userId);
  const markerCdh = round.markerCdh?.trim();
  const isSelf = !!self && ((!!markerCdh && markerCdh === self.cdhNumber) || sameName(round.markerName, self.name));
  if (isSelf) {
    flags.push({ code: 'self-marked', message: 'The player is named as their own marker.' });
  } else {
    const marker = ctx.players.find((p) =>
      p.userId !== round.userId &&
      (markerCdh ? p.cdhNumber === markerCdh : sameName(round.markerName, p.name)));
    if (marker) {
      const together = ctx.rounds.some((r) =>
        r.userId === marker.userId && r.courseId === round.courseId && r.datePlayed === round.datePlayed);
      if (!together) {
        flags.push({
          code: 'marker-mismatch',
          message: `Marker ${marker.name} is playing in the event but has no round at this course on ${round.datePlayed}.`,
        });
      }
    }
  }

  // 8. A handicap no admin has accepted. An override on the round, or
  // accepting the player's new figure, settles it.
  const accepted = round.verifiedHandicap ?? ctx.verifiedHandicap;
  if (typeof round.handicapIndex === 'number' && typeof accepted === 'number' && round.handicapOverride === undefined &&
      round.handicapIndex !== accepted && round.handicapIndex !== ctx.verifiedHandicap) {
    flags.push({
      code: 'handicap-changed',
      message: `Played off handicap index ${round.handicapIndex}, but ${accepted} was checked. Accept the new one on their profile, or set the handicap for this round.`,
    });
  }

  return flags;
}
