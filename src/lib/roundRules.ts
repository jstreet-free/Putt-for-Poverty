// Mirror of api/_lib/roundRules.ts. Duplicated (not imported) because the
// /api functions are bundled separately from the Vite client. Keep the two
// files identical below this header: test/roundRules.test.ts checks they match.

// What a Round must be to be submitted (CONTEXT.md: Round, Event Week, Grace
// Period, Marker). The round form checks these before sending, and
// /api/rounds checks them again before taking a credit.

export const ROUND_HOLES = 18;
export const MAX_HOLE_STROKES = 20;
export const GRACE_HOURS = 48;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export interface EventDates {
  startDate?: string; // ISO; only its date part counts
  endDate?: string;
}

export interface EventWindow {
  startDay: string;   // YYYY-MM-DD, first day rounds count
  endDay: string;     // YYYY-MM-DD, last day rounds count
  deadline: number;   // ms: end of endDay (UTC) plus the Grace Period
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function eventWindow(dates: EventDates | null | undefined): EventWindow | null {
  const startDay = dates?.startDate?.slice(0, 10);
  const endDay = dates?.endDate?.slice(0, 10);
  if (!startDay || !endDay || !DAY.test(startDay) || !DAY.test(endDay) || endDay < startDay) return null;
  return { startDay, endDay, deadline: Date.parse(`${endDay}T00:00:00Z`) + DAY_MS + GRACE_HOURS * HOUR_MS };
}

// Why a round played on datePlayed can't be submitted now, or null if it can.
export function submissionWindowError(dates: EventDates | null | undefined, datePlayed: unknown, now: number): string | null {
  const w = eventWindow(dates);
  if (!w) return 'The Event Week dates have not been set yet.';
  if (typeof datePlayed !== 'string' || !DAY.test(datePlayed) || Number.isNaN(Date.parse(`${datePlayed}T00:00:00Z`))) {
    return 'Choose the date you played.';
  }
  if (datePlayed < w.startDay || datePlayed > w.endDay) {
    return `Only rounds played from ${w.startDay} to ${w.endDay} count.`;
  }
  // A day ahead of UTC is allowed, for players east of Greenwich.
  if (Date.parse(`${datePlayed}T00:00:00Z`) > now + DAY_MS) return "That date hasn't happened yet.";
  if (now > w.deadline) return 'Rounds for this Event Week can no longer be submitted.';
  return null;
}

// Strokes for each of the 18 holes; null for a hole picked up (0 points).
export function validateStrokes(strokes: unknown): string | null {
  if (!Array.isArray(strokes) || strokes.length !== ROUND_HOLES) {
    return `Enter a score for each of the ${ROUND_HOLES} holes (leave it blank if you picked up).`;
  }
  if (!strokes.every((s) => s === null || (Number.isInteger(s) && s >= 1 && s <= MAX_HOLE_STROKES))) {
    return `Each hole's score must be a whole number from 1 to ${MAX_HOLE_STROKES}, or blank if you picked up.`;
  }
  if (strokes.every((s) => s === null)) return 'Enter the scores from your card.';
  return null;
}

export function validateMarkerName(name: unknown): string | null {
  if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
    return "Enter your marker's full name (the person who signed your card).";
  }
  return null;
}
