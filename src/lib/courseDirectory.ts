import { useEffect, useState } from 'react';
import { distanceM } from './courseMath';

// The UK Course Directory: every named golf course in the UK, from
// OpenStreetMap, shipped as a static file (public/uk-golf-courses.json, built
// by scripts/build-uk-courses.ts). It only helps players *find* a course:
// picking one adds it to the Course List, which is still where every par
// comes from (docs/adr/0001). It has names and
// places; the pars to start from are in lib/courseHoles.ts.

export interface DirectoryCourse {
  id: string;        // the same id a map course gets in the Course List, e.g. osm-way-123
  name: string;
  town: string;
  area: string;      // council area, when it differs from the town
  postcode: string;  // only when the map has the club's own postcode
  lat: number;
  lng: number;
  short: boolean;    // marked as fewer than 18 holes (9-hole, par 3)
}

export const DIRECTORY_URL = '/uk-golf-courses.json';
export const DIRECTORY_CREDIT = '© OpenStreetMap contributors';
// With "Near me" and nothing typed, courses this close are offered.
export const NEARBY_M = 25_000;

export function parseDirectory(json: any): DirectoryCourse[] {
  const rows: unknown[] = Array.isArray(json?.courses) ? json.courses : [];
  return rows.flatMap((row) => {
    if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[1] !== 'string') return [];
    const [id, name, town, area, postcode, lat, lng, short] = row;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    return [{ id, name, town: town || '', area: area || '', postcode: postcode || '', lat, lng, short: Boolean(short) }];
  });
}

// "Town, Area" for telling apart courses with the same name.
export function placeLabel(c: Pick<DirectoryCourse, 'town' | 'area'>): string {
  return [c.town, c.area].filter(Boolean).join(', ');
}

// Words a player may or may not type: "Belfry golf club" should still find
// "The Belfry". They count only when the query has nothing else.
const FILLER = new Set(['golf', 'club', 'course', 'gc', 'the', 'and', 'of', 'links', 'clwb', 'golff', 'cwrs']);

export function normalise(text: string): string {
  return text
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function words(text: string): string[] {
  return normalise(text).split(' ').filter(Boolean);
}

export interface Searchable {
  name: string;
  town?: string;
  area?: string;
  postcode?: string;
}

// How well a course matches what was typed, or 0 for not at all. Every word
// typed must start a word of the course's name, town, area or postcode;
// matches in the name count for more than matches on the place.
export function matchScore(query: string, c: Searchable): number {
  const typed = words(query);
  if (typed.length === 0) return 1;
  const meaningful = typed.filter((w) => !FILLER.has(w));
  const needed = meaningful.length > 0 ? meaningful : typed;

  const nameWords = words(c.name);
  const postcode = normalise(c.postcode || '');
  const placeWords = [...words(c.town || ''), ...words(c.area || ''), ...(postcode ? [postcode.replace(' ', ''), postcode.split(' ')[0]] : [])];

  let score = 0;
  for (const w of needed) {
    if (nameWords.some((n) => n.startsWith(w))) score += 10;
    else if (placeWords.some((p) => p.startsWith(w))) score += 4;
    else return 0;
  }
  const name = normalise(c.name);
  const phrase = needed.join(' ');
  if (name.startsWith(phrase) || name.startsWith(`the ${phrase}`)) score += 6;
  else if (name.includes(phrase)) score += 3;
  return score;
}

export interface DirectoryHit {
  course: DirectoryCourse;
  distance?: number;
}

// The directory courses for a search. With a point, the nearest first (and,
// with nothing typed, only those within NEARBY_M); otherwise the best match.
export function searchDirectory(courses: DirectoryCourse[], query: string, opts: {
  near?: { lat: number; lng: number } | null;
  exclude?: Set<string>;
  eventWeek?: boolean;
  limit?: number;
} = {}): DirectoryHit[] {
  const typed = normalise(query);
  if (!typed && !opts.near) return [];
  const hits: (DirectoryHit & { score: number })[] = [];
  for (const course of courses) {
    if (opts.exclude?.has(course.id) || (opts.eventWeek && course.short)) continue;
    const score = typed ? matchScore(typed, course) : 1;
    if (score === 0) continue;
    const distance = opts.near ? distanceM(opts.near, course) : undefined;
    if (!typed && distance !== undefined && distance > NEARBY_M) continue;
    hits.push({ course, distance, score });
  }
  hits.sort((a, b) => (opts.near
    ? (a.distance ?? Infinity) - (b.distance ?? Infinity)
    : b.score - a.score || a.course.name.length - b.course.name.length || a.course.name.localeCompare(b.course.name)));
  return hits.slice(0, opts.limit ?? 8).map(({ course, distance }) => ({ course, distance }));
}

// Loaded once per visit, the first time a course search is shown.
let loading: Promise<DirectoryCourse[]> | null = null;

function loadDirectory(): Promise<DirectoryCourse[]> {
  loading ??= fetch(DIRECTORY_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(parseDirectory)
    .catch((err) => {
      loading = null; // try again next time
      throw err;
    });
  return loading;
}

export function useCourseDirectory(): { courses: DirectoryCourse[]; loading: boolean; failed: boolean } {
  const [courses, setCourses] = useState<DirectoryCourse[]>([]);
  const [state, setState] = useState<'loading' | 'done' | 'failed'>('loading');
  useEffect(() => {
    let live = true;
    loadDirectory()
      .then((list) => { if (live) { setCourses(list); setState('done'); } })
      .catch((err) => { console.warn('UK course list failed to load:', err); if (live) setState('failed'); });
    return () => { live = false; };
  }, []);
  return { courses, loading: state === 'loading', failed: state === 'failed' };
}
