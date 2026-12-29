import { validatePars } from './scoring.js';
import { CourseTees, TeeData, TeeKey, validateTee } from './tees.js';
import { distinctive, normalise, sameName, words } from './courseNames.js';

// The UK Golf Course Data API (docs/adr/0002): how to call it, and how its
// answers become a Course of ours. Nothing here touches the database or
// decides when to call; courseLookup.ts does. The API's data is uneven: any
// field can be null, colours come as "Red" and "red", one course can be
// listed twice, and a Tee's gender is often missing. Anything unclear is left
// out, because a wrong scorecard gives wrong points.

export const API_HOST = 'uk-golf-course-data-api.p.rapidapi.com';
export const PER_MINUTE = 5;
export const PER_MONTH = 200;      // until the API's own headers say
const TIMEOUT_MS = 8_000;
// A club's pin (its building) and a course's centre can be this far apart.
export const MATCH_M = 2_000;

export interface Point { lat: number; lng: number }
export interface ApiClub extends Partial<Point> { id: string; name: string; postcode?: string }
export interface ApiHole { n: number; par: number | null; si: number | null }
export interface ApiTee { name: string; colour: string; gender: string; slope: number | null; rating: number | null; holes: ApiHole[] }
export interface ApiCourse { id: string; name: string; holes: number | null; tees: ApiTee[] }
export interface Scorecard { pars: number[]; tees: CourseTees }
export interface Prefill { pars?: number[]; tees?: CourseTees }

// --- Calling it ---

export interface Limits { limit: number; remaining: number; resetAt: number }

// What the API says is left this month. Its month starts on the day of the
// subscription, so this is worth more than our own count.
export function readLimits(headers: { get(name: string): string | null }, now: number): Limits | null {
  const value = (name: string) => {
    const raw = headers.get(`x-ratelimit-requests-${name}`);
    return raw !== null && /^-?\d+$/.test(raw.trim()) ? Number(raw) : null;
  };
  const limit = value('limit'), remaining = value('remaining'), reset = value('reset');
  if (limit === null || remaining === null || reset === null) return null;
  return { limit, remaining: Math.max(0, remaining), resetAt: now + reset * 1000 };
}

export type ApiAnswer =
  | { kind: 'ok'; json: any; limits: Limits | null }
  | { kind: 'missing'; limits: Limits | null }               // 404
  | { kind: 'minute'; seconds: number; limits: Limits | null }
  | { kind: 'month'; limits: Limits | null }
  | { kind: 'down'; limits: Limits | null };

export async function callApi(path: string, key: string, now: number, fetcher: typeof fetch = fetch): Promise<ApiAnswer> {
  let res: Response;
  let text: string;
  try {
    res = await fetcher(`https://${API_HOST}${path}`, {
      headers: { 'X-RapidAPI-Key': key, 'X-RapidAPI-Host': API_HOST },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (err) {
    console.warn('Course API unreachable:', err instanceof Error ? err.name : 'unknown error');
    return { kind: 'down', limits: null };
  }
  const limits = readLimits(res.headers, now);
  if (res.status === 429) {
    if (limits?.remaining === 0 || /month/i.test(text)) return { kind: 'month', limits };
    const after = Number(res.headers.get('retry-after'));
    return { kind: 'minute', seconds: Number.isFinite(after) && after > 0 ? Math.min(after, 60) : 60, limits };
  }
  if (res.status === 404) return { kind: 'missing', limits };
  if (!res.ok) {
    console.warn(`Course API answered ${res.status}`);
    return { kind: 'down', limits };
  }
  try {
    return { kind: 'ok', json: JSON.parse(text), limits };
  } catch {
    return { kind: 'down', limits };
  }
}

// --- Reading its answers ---

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const list = (v: unknown): any[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

export function parseClubs(json: any): ApiClub[] {
  return list(json?.clubs).flatMap((c) => {
    const lat = num(c.latitude), lng = num(c.longitude);
    if (!str(c.id) || !str(c.name) || lat === null || lng === null) return [];
    return [{ id: str(c.id), name: str(c.name), lat, lng, ...(str(c.postcode) ? { postcode: str(c.postcode) } : {}) }];
  });
}

function parseTee(t: any): ApiTee {
  return {
    name: str(t.name), colour: str(t.colour), gender: str(t.gender), slope: num(t.slope_rating), rating: num(t.course_rating),
    holes: list(t.holes).map((h) => ({ n: num(h.hole_number) ?? 0, par: num(h.par), si: num(h.stroke_index) })),
  };
}

export function parseCourse(json: any): ApiCourse | null {
  const c = json?.course ?? json;
  if (!str(c?.id)) return null;
  return { id: str(c.id), name: str(c.name), holes: num(c.holes), tees: list(c.tee_sets).map(parseTee) };
}

export function parseClubCourses(json: any): ApiCourse[] {
  return list((json?.club ?? json)?.courses).flatMap((c) => parseCourse(c) ?? []);
}

export function metresBetween(a: Point, b: Point): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

// The club a course belongs to: near it, with the same name, and the only one
// like that. Anything less clear is no match.
export function matchClub(course: Point & { name: string }, clubs: ApiClub[]): ApiClub | null {
  const name = course.name.replace(/\([^)]*\)/g, ' '); // "(Birmingham City Council)"
  const matches = clubs.filter((c) => c.lat !== undefined && c.lng !== undefined
    && metresBetween(course, c as Point) <= MATCH_M && sameName(name, c.name));
  return matches.length === 1 ? matches[0] : null;
}

// --- Its Tees ---

const MEN = new Set(['men', 'mens', 'male', 'gents', 'm']);
const WOMEN = new Set(['women', 'womens', 'female', 'ladies', 'lady', 'f']);

function genderOf(t: ApiTee): TeeKey | null {
  for (const text of [t.gender, t.name]) {
    const w = words(text);
    if (w.some((x) => WOMEN.has(x))) return 'women';
    if (w.some((x) => MEN.has(x))) return 'men';
  }
  return null;
}

// "yellow" for a Tee called just that. "Winter Yellow" is another Tee.
function plainColour(t: ApiTee): string | null {
  const plain = (text: string) => words(text).filter((w) => !MEN.has(w) && !WOMEN.has(w) && w !== 'tee' && w !== 'tees').join(' ');
  const name = plain(t.name), colour = plain(t.colour);
  if (name && colour && name !== colour) return null;
  return name || colour || null;
}

const COLOUR: Record<TeeKey, string> = { men: 'yellow', women: 'red' };

// `sure` asks for a Tee marked as that gender's. Without it, one with no
// gender will do: good enough to fill in a form, not to score a round.
function teesFor(tees: ApiTee[], key: TeeKey, sure: boolean): ApiTee[] {
  return tees.filter((t) => plainColour(t) === COLOUR[key] && (sure ? genderOf(t) === key : [key, null].includes(genderOf(t))));
}

export function hasYellow(course: ApiCourse): boolean {
  return teesFor(course.tees, 'men', false).length > 0;
}

function card(t: ApiTee): { pars: number[]; strokeIndex: number[]; slope: number; courseRating: number } | null {
  const holes = Array.from({ length: 18 }, (_, i) => t.holes.filter((h) => h.n === i + 1));
  if (t.holes.length !== 18 || holes.some((h) => h.length !== 1)) return null;
  const pars = holes.map(([h]) => h.par as number);
  if (validatePars(pars, 18)) return null;
  return { pars, strokeIndex: holes.map(([h]) => h.si as number), slope: t.slope as number, courseRating: t.rating as number };
}

// The one value they all agree on, or null.
function agreed<T>(values: T[]): T | null {
  return values.length > 0 && new Set(values.map((v) => JSON.stringify(v))).size === 1 ? values[0] : null;
}

const same = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => n === b[i]);

function teeOn(pars: number[], tees: ApiTee[]): TeeData | null {
  return agreed(tees.flatMap((t) => {
    const c = card(t);
    if (!c) return [];
    const { pars: own, ...rest } = c;
    const tee: TeeData = { ...(same(own, pars) ? {} : { pars: own }), ...rest };
    return validateTee(tee, { holes: 18, pars }) === null ? [tee] : [];
  }));
}

// What a course from the API gives us: a scorecard sure enough to score
// rounds with (men's yellow Tee complete), and what can fill in a form. Given
// several listings of one course, only what they agree on counts.
export function readScorecard(...listings: ApiCourse[]): { sure: Scorecard | null; prefill: Prefill } {
  const tees = listings.filter((c) => c.holes === 18).flatMap((c) => c.tees);
  const read = (sure: boolean): Prefill => {
    const pars = agreed(teesFor(tees, 'men', sure).flatMap((t) => card(t)?.pars ? [card(t)!.pars] : []));
    if (!pars) return {};
    const read: CourseTees = {};
    for (const key of ['men', 'women'] as const) {
      const tee = teeOn(pars, teesFor(tees, key, sure));
      if (tee && !(key === 'men' && tee.pars)) read[key] = tee;
    }
    return { pars, tees: read };
  };
  const sure = read(true);
  const loose = read(false);
  return {
    sure: sure.pars && sure.tees?.men ? { pars: sure.pars, tees: sure.tees } : null,
    prefill: sure.pars ? { pars: sure.pars, tees: { ...loose.tees, ...sure.tees } } : loose,
  };
}

// --- A club's several courses ---

export function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

// What a course is called apart from its club: "Brabazon", or '' when it's
// just the club's course.
export function labelOf(courseName: string, ...clubNames: string[]): string {
  const club = new Set(clubNames.flatMap(distinctive));
  const own = distinctive(courseName).filter((w) => !club.has(w));
  return normalise(courseName).split(' ').filter((w) => own.includes(w)).join(' ');
}

export interface Option { apiIds: string[]; label: string; name: string }

// The 18-hole courses to pick from. `several` when the club has more than one
// real course, so the player must say which. The same course listed twice is
// one course; readScorecard then checks that its listings agree.
export function courseOptions(courses: ApiCourse[], clubName: string, courseName: string): { several: boolean; options: Option[] } {
  const full = courses.filter((c) => c.holes === 18).map((c) => ({ ...c, label: labelOf(c.name, clubName, courseName) }));
  const labels = [...new Set(full.map((c) => c.label))];
  const options = labels.flatMap((label) => {
    const usable = full.filter((c) => c.label === label && hasYellow(c));
    return usable.length > 0 ? [{ apiIds: usable.map((c) => c.id), label, name: usable[0].name }] : [];
  });
  return { several: labels.length > 1, options };
}

// --- Joining it to a course already in the list ---

export interface ListedCourse { holes: number; pars: number[]; checked: boolean; tees?: CourseTees }

// What the API may change on a course in the list, or null for nothing.
// Pars and Tees an admin checked are never touched. An Unchecked Course is
// checked only if the API agrees with all of it; if not, the API's version is
// kept beside it for an admin.
export function mergeScorecard(listed: ListedCourse, api: Scorecard): { tees?: CourseTees; checked?: true; apiVersion?: Scorecard } | null {
  if (listed.holes !== 18) return null;
  const agrees = same(listed.pars, api.pars);
  const missing: CourseTees = {};
  for (const key of ['men', 'women'] as const) {
    if (api.tees[key] && validateTee(listed.tees?.[key], listed) !== null) missing[key] = api.tees[key];
  }
  if (listed.checked) {
    return agrees && Object.keys(missing).length > 0 ? { tees: { ...listed.tees, ...missing } } : null;
  }
  const canonical = (t?: TeeData) => JSON.stringify(t && [t.pars ?? listed.pars, t.strokeIndex, t.slope, t.courseRating]);
  const unproven = (['men', 'women'] as const).some((key) => listed.tees?.[key] && canonical(listed.tees[key]) !== canonical(api.tees[key]));
  if (!agrees || unproven) return { apiVersion: api };
  return { checked: true, tees: { ...listed.tees, ...missing } };
}
