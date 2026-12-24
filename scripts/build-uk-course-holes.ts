// Builds public/uk-course-holes.json: the pars and Stroke Index the map has
// for the courses in public/uk-golf-courses.json (src/lib/courseHoles.ts).
//
//   npx tsx scripts/build-uk-course-holes.ts
//
// Run it after build-uk-courses.ts. Holes are matched to the course whose
// boundary they're in, then read by the same code as the live map lookup
// (api/_lib/courseMap.ts), so the ids and rules are the same.
//
// OpenStreetMap data is © OpenStreetMap contributors, under the ODbL.
import fs from 'node:fs';
import path from 'node:path';
import { parseCourses } from '../api/_lib/courseMap';
import { completeStrokeIndex } from '../src/lib/courseHoles';
import { OsmElement, UK, overpass } from './overpass';

const PUBLIC = path.join(import.meta.dirname, '..', 'public');
const OUT = path.join(PUBLIC, 'uk-course-holes.json');

type Point = { lat: number; lon: number };

const directory = new Set<string>(
  JSON.parse(fs.readFileSync(path.join(PUBLIC, 'uk-golf-courses.json'), 'utf8')).courses.map((row: any[]) => row[0]),
);
const areas = (await overpass(
  `[out:json][timeout:180];${UK}(way["leisure"="golf_course"](area.uk);relation["leisure"="golf_course"](area.uk););out tags geom;`,
)).filter((e) => directory.has(`osm-${e.type}-${e.id}`));
const holes = (await overpass(`[out:json][timeout:180];${UK}way["golf"="hole"](area.uk);out tags center;`)).filter((h) => h.center);
console.log(`${areas.length} course boundaries, ${holes.length} holes`);

// Every edge of a boundary. For even-odd testing the order doesn't matter,
// so a relation's rings and cut-outs need no joining up.
function edgesOf(e: OsmElement): [Point, Point][] {
  const lines = e.geometry ? [e.geometry] : (e.members || []).filter((m) => m.type === 'way').map((m) => m.geometry || []);
  return lines.flatMap((line) => line.slice(1).flatMap((b, i) => (line[i] && b ? [[line[i]!, b] as [Point, Point]] : [])));
}
function inside(p: Point, edges: [Point, Point][]): boolean {
  let odd = false;
  for (const [a, b] of edges) {
    if ((a.lat > p.lat) !== (b.lat > p.lat) && p.lon < ((b.lon - a.lon) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lon) odd = !odd;
  }
  return odd;
}

const rows: unknown[][] = [];
for (const area of areas) {
  const edges = edgesOf(area);
  if (edges.length === 0) continue;
  let south = Infinity, north = -Infinity, west = Infinity, east = -Infinity;
  for (const [a] of edges) {
    south = Math.min(south, a.lat); north = Math.max(north, a.lat);
    west = Math.min(west, a.lon); east = Math.max(east, a.lon);
  }
  const mine = holes.filter(({ center: c }) =>
    c!.lat >= south && c!.lat <= north && c!.lon >= west && c!.lon <= east && inside(c!, edges));
  if (mine.length === 0) continue;

  const center = { lat: (south + north) / 2, lon: (west + east) / 2 };
  const base = `osm-${area.type}-${area.id}`;
  const courses = parseCourses([{ type: 'split' }, { ...area, center }, ...mine], center.lat, center.lon);
  if (!courses.some((c) => Object.keys(c.holePars).length > 0)) continue;
  for (const c of courses) {
    const pars = Array.from({ length: 18 }, (_, i) => c.holePars[i + 1] ?? 0).join('').replace(/0+$/, '');
    const men = completeStrokeIndex(c.menSi) ?? 0;
    const women = completeStrokeIndex(c.womenSi) ?? 0;
    rows.push([c.id, c.id === base ? '' : c.name, pars, ...(women ? [men, women] : men ? [men] : [])]);
  }
}
rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));

fs.writeFileSync(OUT, JSON.stringify({
  source: 'OpenStreetMap',
  attribution: '© OpenStreetMap contributors',
  licence: 'ODbL 1.0',
  built: new Date().toISOString().slice(0, 10),
  fields: ['id', 'name', 'pars', 'menSi', 'womenSi'],
  courses: rows,
}));
const full = rows.filter((r) => /^[1-9]{18}$/.test(String(r[2]))).length;
console.log(`Wrote ${rows.length} courses: ${full} with all 18 pars, ${rows.filter((r) => r[3]).length} with a men's stroke index, ${rows.filter((r) => r[4]).length} with a women's`);
