import { HttpError } from './http.js';
import { MAX_PAR, MIN_PAR } from './scoring.js';

// Looks up golf courses near a point in OpenStreetMap, for adding a course
// to the Course List. Server-side only, and only when someone adds a course:
// rounds never depend on it (docs/adr/0001-course-list-over-live-map-lookup.md).
// Courses are `leisure=golf_course` areas; their holes are `golf=hole` ways
// tagged with `ref` (hole number) and `par`. Coverage is patchy, so a result
// says which holes the map had a par for and the player fills in the rest.

export interface MapCourse {
  id: string;        // stable per OpenStreetMap course, e.g. osm-way-123
  name: string;
  inside: boolean;   // the point is within the course boundary, not just near it
  distanceM: number; // from the point to the course's centre
  lat?: number;
  lng?: number;
  holePars: Record<number, number>; // hole number -> par, only holes the map has a par for
  menSi: Record<number, number>;    // hole number -> Stroke Index, where the map has one
  womenSi: Record<number, number>;
}

// The main Overpass instance is often busy; the mirror serves the same data.
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
export const SEARCH_RADIUS_M = 1500;
const REQUEST_TIMEOUT_MS = 20_000;

// Public Overpass servers turn away anonymous scripts, so say who's asking.
// The main server answers 406 to an agent that includes a web address.
const USER_AGENT = 'PuttForPoverty/1.0 (charity golf course lookup)';

// One request: the courses the point is inside (listed first, before a
// "split" marker) and near, each followed by the holes mapped within it.
export function buildQuery(lat: number, lng: number): string {
  const at = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  return `[out:json][timeout:25];
is_in(${at})->.here;
(way(pivot.here)["leisure"="golf_course"];relation(pivot.here)["leisure"="golf_course"];)->.inside;
(way["leisure"="golf_course"](around:${SEARCH_RADIUS_M},${at});relation["leisure"="golf_course"](around:${SEARCH_RADIUS_M},${at});)->.near;
.inside out ids;
make split;out;
(.inside;.near;)->.courses;
foreach.courses->.c(
  .c out tags center;
  .c map_to_area->.a;
  way["golf"="hole"](area.a);
  out tags center;
);`;
}

async function runOverpass(query: string): Promise<any[]> {
  for (const endpoint of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }).toString(),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      // A query that ran out of time still comes back as a 200, with a remark.
      if (!Array.isArray(json?.elements) || /error|timed out/i.test(json.remark || '')) {
        throw new Error(json?.remark || 'Unexpected response');
      }
      return json.elements;
    } catch (err) {
      console.warn(`Course lookup via ${endpoint} failed:`, err);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new HttpError(503, "Couldn't reach the course map right now. Add the course by typing its par instead, or try again in a minute.");
}

function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

interface HoleData {
  holePars: Record<number, number>;
  menSi: Record<number, number>;
  womenSi: Record<number, number>;
}

// This many hole numbers claimed twice means two courses, not a stray hole.
const MIXED_COURSES = 3;

const parts = (value?: string) => String(value ?? '').split(/[;,/]/).map((p) => parseInt(p.trim(), 10));
const inRange = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;

// A hole's `ref` may cover two holes ("1;10" or "1/10" on a 9-hole course
// played twice), with a stroke index for each ("9 / 10"), and its `par` may
// list several tees ("4;5") — the first is used. A hole line that strays
// into a neighbouring course gets picked up by that course too, so when two
// holes claim the same number, the one nearer the course's centre wins. But
// when many numbers are claimed twice the area holds two unlabelled courses,
// and a number they disagree on is left out rather than guessed.
function holeDataOf(holes: any[], centre?: { lat: number; lon: number }): HoleData {
  interface Claim { dist: number; par?: number; men?: number; women?: number }
  const claims = new Map<number, Claim[]>();
  for (const hole of holes) {
    const t = hole.tags;
    const refs = parts(t.ref);
    const par = parts(t.par)[0];
    const men = parts(t['handicap:men'] ?? t['handicap:yellow'] ?? t.handicap);
    const women = parts(t['handicap:women'] ?? t['handicap:red']);
    const si = (list: number[], i: number) => (list.length === refs.length && inRange(list[i], 1, 18) ? list[i] : undefined);
    const dist = hole.center && centre ? distanceM(hole.center, centre) : 0;
    refs.forEach((ref, i) => {
      if (!inRange(ref, 1, 36)) return;
      claims.set(ref, [...(claims.get(ref) || []), {
        dist, par: inRange(par, MIN_PAR, MAX_PAR) ? par : undefined, men: si(men, i), women: si(women, i),
      }]);
    });
  }

  const mixed = [...claims.values()].filter((c) => c.length > 1).length >= MIXED_COURSES;
  const pick = (field: 'par' | 'men' | 'women') => {
    const out: Record<number, number> = {};
    for (const [ref, list] of claims) {
      const known = list.filter((c) => c[field] !== undefined).sort((a, b) => a.dist - b.dist);
      if (known.length === 0 || (mixed && known.some((c) => c[field] !== known[0][field]))) continue;
      out[ref] = known[0][field]!;
    }
    return out;
  };
  return { holePars: pick('par'), menSi: pick('men'), womenSi: pick('women') };
}

export function parseCourses(elements: any[], lat: number, lng: number): MapCourse[] {
  const splitAt = elements.findIndex((el) => el.type === 'split');
  const insideKeys = new Set(elements.slice(0, Math.max(splitAt, 0)).map((el) => `${el.type}-${el.id}`));

  // Each course element is followed by the holes found inside it.
  const venues: { key: string; tags: Record<string, string>; center?: { lat: number; lon: number }; holes: any[] }[] = [];
  for (const el of elements.slice(splitAt + 1)) {
    if (el.tags?.leisure === 'golf_course') {
      venues.push({ key: `${el.type}-${el.id}`, tags: el.tags, center: el.center, holes: [] });
    } else if (el.tags?.golf === 'hole' && venues.length > 0) {
      venues[venues.length - 1].holes.push(el);
    }
  }

  const here = { lat, lon: lng };
  const courses: MapCourse[] = [];
  for (const venue of venues) {
    const venueName = venue.tags.name || venue.tags['name:en'] || 'Unnamed golf course';
    const base = {
      inside: insideKeys.has(venue.key),
      distanceM: venue.center ? Math.round(distanceM(here, venue.center)) : 0,
      lat: venue.center?.lat,
      lng: venue.center?.lon,
    };

    // One area can hold several courses (e.g. a 54-hole resort), told apart
    // by the holes' golf:course:name. With fewer than two, it's one course.
    const groups = new Map<string, any[]>();
    const labels = new Map<string, string>(); // "East" and "east" are one course
    for (const hole of venue.holes) {
      const label = String(hole.tags['golf:course:name'] || '').trim();
      if (!labels.has(slug(label))) labels.set(slug(label), label);
      const sub = labels.get(slug(label))!;
      groups.set(sub, [...(groups.get(sub) || []), hole]);
    }
    const named = [...groups.keys()].filter(Boolean);

    if (named.length < 2) {
      courses.push({ id: `osm-${venue.key}`, name: venueName, ...base, ...holeDataOf(venue.holes, venue.center) });
      continue;
    }
    for (const sub of named) {
      courses.push({
        id: `osm-${venue.key}-${slug(sub)}`,
        name: sub.toLowerCase().includes(venueName.toLowerCase()) ? sub : `${venueName} — ${sub}`,
        ...base,
        ...holeDataOf(groups.get(sub)!, venue.center),
      });
    }
    // Unlabelled holes alongside labelled courses only count as a course of
    // their own if there are enough of them to be one.
    const unnamed = groups.get('') || [];
    if (unnamed.length >= 9) {
      courses.push({ id: `osm-${venue.key}`, name: venueName, ...base, ...holeDataOf(unnamed, venue.center) });
    }
  }

  return courses.sort((a, b) =>
    Number(b.inside) - Number(a.inside) ||
    a.distanceM - b.distanceM ||
    Object.keys(b.holePars).length - Object.keys(a.holePars).length
  );
}

export async function findMapCoursesNear(lat: number, lng: number): Promise<MapCourse[]> {
  return parseCourses(await runOverpass(buildQuery(lat, lng)), lat, lng);
}
