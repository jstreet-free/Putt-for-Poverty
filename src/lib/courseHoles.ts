import type { DirectoryCourse } from './courseDirectory';
import type { MapCourse } from './courses';

// The pars and Stroke Index the map knows for the Course Directory's courses,
// shipped as a static file (public/uk-course-holes.json, built by
// scripts/build-uk-course-holes.ts). Only a starting point for the add and
// edit forms: volunteers map these, so a person checks them against the
// scorecard, and rounds score from the Course List (docs/adr/0001).

export interface CourseHoles {
  id: string;                      // the Course List id; osm-way-123-west for one of a club's several courses
  name: string;                    // only for one of several courses, else ''
  holePars: Record<number, number>; // only the holes the map has a par for
  menSi?: number[];                // all 18, or not there
  womenSi?: number[];
}

export const HOLES_URL = '/uk-course-holes.json';

// A usable Stroke Index: 1 to 18, each once. Anything else is a mapping slip.
export function completeStrokeIndex(si: Record<number, number>): number[] | undefined {
  const list = Array.from({ length: 18 }, (_, i) => si[i + 1]);
  return list.every((n) => Number.isInteger(n) && n >= 1 && n <= 18) && new Set(list).size === 18 ? list : undefined;
}

// Rows are [id, name, pars, menSi, womenSi]: pars one digit a hole, 0 where
// the map has none; each stroke index a list of 18, or 0.
export function parseHoles(json: any): CourseHoles[] {
  const rows: unknown[] = Array.isArray(json?.courses) ? json.courses : [];
  const strokeIndex = (list: unknown) =>
    (Array.isArray(list) ? completeStrokeIndex(Object.fromEntries(list.map((n, i) => [i + 1, n]))) : undefined);
  return rows.flatMap((row) => {
    if (!Array.isArray(row) || typeof row[0] !== 'string' || !/^\d{0,18}$/.test(row[2])) return [];
    const holePars: Record<number, number> = {};
    [...String(row[2])].forEach((d, i) => { if (d !== '0') holePars[i + 1] = Number(d); });
    return [{ id: row[0], name: row[1] || '', holePars, menSi: strokeIndex(row[3]), womenSi: strokeIndex(row[4]) }];
  });
}

// The holes for a course picked from the directory: one entry, or one for
// each course at a club that has several.
export function holesOfCourse(all: CourseHoles[], start: DirectoryCourse): MapCourse[] {
  return all
    .filter((h) => h.id === start.id || h.id.startsWith(`${start.id}-`))
    .map((h) => ({
      id: h.id, name: h.name || start.name, inside: false, distanceM: 0, lat: start.lat, lng: start.lng, holePars: h.holePars,
    }));
}

// Loaded once per visit, the first time a course is added or edited.
let loading: Promise<CourseHoles[]> | null = null;

export function loadCourseHoles(): Promise<CourseHoles[]> {
  loading ??= fetch(HOLES_URL, { signal: AbortSignal.timeout(15_000) })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(parseHoles)
    .catch((err) => {
      loading = null; // try again next time
      throw err;
    });
  return loading;
}
