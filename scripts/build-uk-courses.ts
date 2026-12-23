// Builds public/uk-golf-courses.json: every named golf course in the UK, so
// players can find theirs in the course search (src/lib/courseDirectory.ts).
//
//   npx tsx scripts/build-uk-courses.ts
//
// Run it again now and then to pick up new courses; commit the result. The
// app never calls these services itself (docs/adr/0001): the file is static.
//
//   - Courses: OpenStreetMap, every leisure=golf_course in the UK (Overpass).
//   - Town: the course's own address, or the nearest town or village on the map.
//   - Area: the council area of the nearest postcode (postcodes.io). Only the
//     course's coordinates are sent.
//
// OpenStreetMap data is © OpenStreetMap contributors, under the ODbL; the
// course search credits it.
import fs from 'node:fs';
import path from 'node:path';

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
// No web address in it: the main Overpass server answers 406 to one that has.
const USER_AGENT = 'PuttForPoverty/1.0 (charity golf course list build)';
const OUT = path.join(import.meta.dirname, '..', 'public', 'uk-golf-courses.json');

const UK = 'area["ISO3166-1"="GB"][admin_level=2]->.uk;';
const COURSES_QUERY = `[out:json][timeout:180];${UK}(way["leisure"="golf_course"](area.uk);relation["leisure"="golf_course"](area.uk););out tags center;`;
const PLACES_QUERY = `[out:json][timeout:180];${UK}node["place"~"^(city|town|village|suburb)$"]["name"](area.uk);out qt;`;

// Not somewhere to play a round of golf.
const NOT_A_COURSE_TAGS = new Set(['driving_range', 'pitch_and_putt', 'footgolf', 'miniature', 'mini_golf']);
const NOT_A_COURSE_NAME = /driving range|footgolf|foot golf|pitch (and|&|n) putt|crazy golf|mini golf|minigolf|adventure golf|putting green|golf range/i;
// Fewer than 18 holes, so never an Event Week course.
const SHORT_TAGS = new Set(['3_hole', '4_hole', '5_hole', '6_hole', '9_hole', '12_hole']);
const SHORT_NAME = /\b(9|nine|six|6)[- ]hole|\bpar[- ]?3\b|\bpar three\b/i;

interface OsmElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

async function overpass(query: string): Promise<OsmElement[]> {
  for (const endpoint of OVERPASS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }).toString(),
        signal: AbortSignal.timeout(300_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!Array.isArray(json?.elements) || /error|timed out/i.test(json.remark || '')) throw new Error(json?.remark || 'no elements');
      return json.elements;
    } catch (err) {
      console.warn(`Overpass ${endpoint} failed:`, (err as Error).message);
    }
  }
  throw new Error('Every Overpass server failed. Try again in a few minutes.');
}

// The council area of the postcode nearest each point, 100 at a time.
async function councilAreas(points: { lat: number; lon: number }[]): Promise<(string | null)[]> {
  const out: (string | null)[] = [];
  for (let i = 0; i < points.length; i += 100) {
    const batch = points.slice(i, i + 100);
    const body = JSON.stringify({
      geolocations: batch.map((p) => ({ latitude: p.lat, longitude: p.lon, radius: 2000, limit: 1 })),
    });
    let json: any = null;
    for (let attempt = 0; attempt < 4 && !json; attempt++) {
      try {
        const res = await fetch('https://api.postcodes.io/postcodes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
          body,
          signal: AbortSignal.timeout(60_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        json = await res.json();
      } catch (err) {
        console.warn(`postcodes.io batch ${i} failed:`, (err as Error).message);
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
    batch.forEach((_, j) => out.push(json?.result?.[j]?.result?.[0]?.admin_district ?? null));
    await new Promise((r) => setTimeout(r, 250));
  }
  return out;
}

function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// Places bucketed by 0.1° so the nearest one is found without scanning all.
function placeFinder(places: OsmElement[]) {
  const grid = new Map<string, OsmElement[]>();
  const key = (lat: number, lon: number) => `${Math.floor(lat * 10)}:${Math.floor(lon * 10)}`;
  for (const p of places) {
    if (p.lat === undefined || p.lon === undefined) continue;
    const k = key(p.lat, p.lon);
    grid.set(k, [...(grid.get(k) || []), p]);
  }
  // The nearest of the given kinds within maxKm (0.1° ≈ 11 km north-south).
  return (at: { lat: number; lon: number }, kinds: string[], maxKm: number): string | null => {
    const reach = Math.ceil(maxKm / 6);
    let best: { name: string; d: number } | null = null;
    const la = Math.floor(at.lat * 10), lo = Math.floor(at.lon * 10);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach * 2; dx <= reach * 2; dx++) {
        for (const p of grid.get(`${la + dy}:${lo + dx}`) || []) {
          if (!kinds.includes(p.tags!.place)) continue;
          const d = distanceKm(at, { lat: p.lat!, lon: p.lon! });
          if (d <= maxKm && (!best || d < best.d)) best = { name: p.tags!.name, d };
        }
      }
    }
    return best?.name ?? null;
  };
}

const UK_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/;
function cleanPostcode(value?: string): string {
  const p = (value || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!UK_POSTCODE.test(p)) return '';
  return p.includes(' ') ? p : `${p.slice(0, -3)} ${p.slice(-3)}`;
}

const elements = await overpass(COURSES_QUERY);
console.log(`${elements.length} golf course areas on the map`);
const places = await overpass(PLACES_QUERY);
console.log(`${places.length} towns, villages and suburbs`);
const nearest = placeFinder(places);

// The UK's map area also holds its overseas territories (Cayman, St Helena…).
const inUk = (at: { lat: number; lon: number }) => at.lat > 49.8 && at.lat < 61 && at.lon > -8.7 && at.lon < 2;

const courses = elements.filter((e) => {
  const t = e.tags || {};
  const name = (t.name || '').trim();
  return name && e.center && inUk(e.center) && t.disused !== 'yes'
    && !NOT_A_COURSE_TAGS.has(t['golf:course']) && !NOT_A_COURSE_TAGS.has(t.golf)
    && !NOT_A_COURSE_NAME.test(name);
});
const areas = await councilAreas(courses.map((e) => e.center!));

// [id, name, town, area, postcode, lat, lng, short]
const rows = courses.map((e, i) => {
  const t = e.tags!;
  const at = e.center!;
  const town = (t['addr:city'] || t['addr:town'] || t['addr:village']
    || nearest(at, ['city', 'town', 'village', 'suburb'], 4)
    || nearest(at, ['city', 'town'], 20) || '').trim();
  const area = (areas[i] || '').trim();
  const short = SHORT_TAGS.has(t['golf:course']) || SHORT_NAME.test(t.name) ? 1 : 0;
  return [
    `osm-${e.type}-${e.id}`, t.name.trim(), town, area === town ? '' : area,
    cleanPostcode(t['addr:postcode']), Number(at.lat.toFixed(5)), Number(at.lon.toFixed(5)), short,
  ];
}).sort((a, b) => String(a[1]).localeCompare(String(b[1])));

fs.writeFileSync(OUT, JSON.stringify({
  source: 'OpenStreetMap',
  attribution: '© OpenStreetMap contributors',
  licence: 'ODbL 1.0',
  built: new Date().toISOString().slice(0, 10),
  fields: ['id', 'name', 'town', 'area', 'postcode', 'lat', 'lng', 'short'],
  courses: rows,
}));
console.log(`Wrote ${rows.length} courses to ${path.relative(process.cwd(), OUT)}`);
