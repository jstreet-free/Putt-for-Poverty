// Mirror of api/_lib/tees.ts. Duplicated (not imported) because the /api
// functions are bundled separately from the Vite client. Keep the two files
// identical below this header: test/tees.test.ts checks they match.

// A Course's Tees: what net Stableford needs beyond the pars (CONTEXT.md:
// Tee, Stroke Index, Slope, Course Rating, Event-Ready Course).

export type TeeKey = 'men' | 'women';

// Event Week rule: men play off yellow, women off red.
export const TEE_KEYS: TeeKey[] = ['men', 'women'];
export const TEE_LABEL: Record<TeeKey, string> = { men: "Men's yellow tees", women: "Women's red tees" };

export interface TeeData {
  pars?: number[];       // only when this tee's pars differ from the course's
  strokeIndex: number[]; // one per hole, 1 = hardest
  slope: number;         // whole number, 55-155
  courseRating: number;  // one decimal, e.g. 70.4
}

// A Tee a player copied from the scorecard with their round (roundId).
export interface SuggestedTee extends TeeData {
  roundId: string;
  at: string;
}

export type CourseTees = Partial<Record<TeeKey, TeeData>>;

export interface CourseLike {
  holes: number;
  pars: number[];
  checked?: boolean;
  tees?: CourseTees;
}

export const MIN_SLOPE = 55;
export const MAX_SLOPE = 155;
export const STANDARD_SLOPE = 113;
// How far a Course Rating can sit from its par before it's surely a typo.
export const MAX_RATING_GAP = 15;
export const MIN_TEE_PAR = 2;
export const MAX_TEE_PAR = 6;

export function teeForGender(gender: unknown): TeeKey | null {
  return gender === 'male' ? 'men' : gender === 'female' ? 'women' : null;
}

export function sum(values: number[]): number {
  return values.reduce((total, v) => total + v, 0);
}

// The pars a round from this tee is played to.
export function teePars(course: CourseLike, key: TeeKey): number[] {
  return course.tees?.[key]?.pars ?? course.pars;
}

// Every number from 1 to the number of holes, each used once.
export function validateStrokeIndex(strokeIndex: unknown, holes: number): string | null {
  if (!Array.isArray(strokeIndex) || strokeIndex.length !== holes) {
    return `Stroke index must be set for each of the ${holes} holes.`;
  }
  if (!strokeIndex.every((n) => Number.isInteger(n) && n >= 1 && n <= holes)) {
    return `Each hole's stroke index must be a whole number from 1 to ${holes}.`;
  }
  const missing = Array.from({ length: holes }, (_, i) => i + 1).filter((n) => !strokeIndex.includes(n));
  if (missing.length) {
    return `Stroke index must use each number from 1 to ${holes} once (missing ${missing.join(', ')}).`;
  }
  return null;
}

export function validateTee(tee: unknown, course: { holes: number; pars: number[] }): string | null {
  if (!tee || typeof tee !== 'object') return 'Tee details are missing.';
  const t = tee as Partial<TeeData>;
  if (t.pars !== undefined) {
    if (!Array.isArray(t.pars) || t.pars.length !== course.holes) {
      return `Par must be set for each of the ${course.holes} holes.`;
    }
    if (!t.pars.every((p) => Number.isInteger(p) && p >= MIN_TEE_PAR && p <= MAX_TEE_PAR)) {
      return `Each hole's par must be a whole number from ${MIN_TEE_PAR} to ${MAX_TEE_PAR}.`;
    }
  }
  const siError = validateStrokeIndex(t.strokeIndex, course.holes);
  if (siError) return siError;
  if (!Number.isInteger(t.slope) || (t.slope as number) < MIN_SLOPE || (t.slope as number) > MAX_SLOPE) {
    return `Slope must be a whole number from ${MIN_SLOPE} to ${MAX_SLOPE}.`;
  }
  const rating = t.courseRating;
  if (typeof rating !== 'number' || !Number.isFinite(rating) || Math.abs(rating * 10 - Math.round(rating * 10)) > 1e-9) {
    return 'Course rating must be a number with at most one decimal place, e.g. 70.4.';
  }
  const par = sum(t.pars ?? course.pars);
  if (Math.abs(rating - par) > MAX_RATING_GAP) {
    return `A course rating of ${rating} is too far from par ${par}. Check the scorecard.`;
  }
  return null;
}

// Whether rounds from one Tee can be scored: an 18-hole course an admin has
// checked, with that Tee complete. The other Tee can still be missing.
export function teeReady(course: CourseLike, key: TeeKey): boolean {
  return course.holes === 18 && !!course.checked && validateTee(course.tees?.[key], course) === null;
}

// Whether a course is fully ready for the Event Week (both Tees), and if not,
// what an admin still has to do, in words they read.
export function eventReadiness(course: CourseLike): { ready: boolean; missing: string[] } {
  const missing: string[] = [];
  if (course.holes !== 18) missing.push('18 holes');
  if (!course.checked) missing.push('an admin check of the pars');
  for (const key of TEE_KEYS) {
    if (validateTee(course.tees?.[key], course) !== null) missing.push(TEE_LABEL[key].toLowerCase());
  }
  return { ready: missing.length === 0, missing };
}
