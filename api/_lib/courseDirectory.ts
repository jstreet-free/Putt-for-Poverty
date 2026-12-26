import fs from 'node:fs';
import path from 'node:path';

// The Course Directory (public/uk-golf-courses.json) for the server. Read
// from disk, not imported: importing JSON has crashed functions on Vercel
// before (firebaseAdmin.ts). vercel.json's includeFiles ships the files with
// api/courses.ts.

export interface DirectoryEntry {
  id: string;
  name: string;
  postcode: string;
  lat: number;
  lng: number;
  short: boolean;    // fewer than 18 holes
  several: boolean;  // the map has more than one course at this club
}

function read(file: string): any[][] {
  const json = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public', file), 'utf8'));
  return Array.isArray(json?.courses) ? json.courses : [];
}

let loaded: Map<string, DirectoryEntry> | null = null;

export function courseDirectory(): Map<string, DirectoryEntry> {
  if (loaded) return loaded;
  const parts = new Set(read('uk-course-holes.json').map((r) => baseId(String(r[0]))).filter((id, i, all) => all.indexOf(id) !== i));
  loaded = new Map(read('uk-golf-courses.json').map(([id, name, , , postcode, lat, lng, short]) =>
    [id, { id, name, postcode: postcode || '', lat, lng, short: Boolean(short), several: parts.has(id) }]));
  return loaded;
}

// osm-way-123 for osm-way-123-west, one of a club's several courses.
export function baseId(id: string): string {
  return /^osm-[a-z]+-\d+/.exec(id)?.[0] ?? id;
}
