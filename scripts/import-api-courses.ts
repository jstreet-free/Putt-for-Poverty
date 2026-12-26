// Fills the Course List with the courses around a point from the UK Golf
// Course Data API (docs/adr/0002).
//
//   npx tsx scripts/import-api-courses.ts --near 52.4862,-1.8904 --radius 15 --max-requests 70
//   ... and --apply to really do it. Without it nothing is asked or written.
//
// It writes to the real Firebase project, with the same credentials as the
// server (FIREBASE_SERVICE_ACCOUNT_KEY in .env), and needs RAPIDAPI_KEY.
// The API allows 5 requests a minute, so 70 take about 15 minutes. Stopping
// it is safe: run it again and it carries on without repeating a request.
import 'dotenv/config';
import { importCourses } from '../api/_lib/courseLookup';

const option = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] ?? '' : fallback;
};
const [lat, lng] = option('near', '52.4862,-1.8904').split(',').map(Number);
const radiusMiles = Number(option('radius', '15'));
const maxRequests = Number(option('max-requests', '70'));
const apply = process.argv.includes('--apply');
if (![lat, lng, radiusMiles].every(Number.isFinite) || radiusMiles <= 0 || !Number.isInteger(maxRequests) || maxRequests < 1) {
  console.error('Use: --near LAT,LNG --radius MILES --max-requests N [--apply]');
  process.exit(1);
}

const r = await importCourses({ near: { lat, lng }, radiusMiles, maxRequests }, apply, { log: console.log });
const show = (title: string, names: string[]) => { if (names.length) console.log(`\n${title} (${names.length}):\n${names.map((n) => `  ${n}`).join('\n')}`); };

if (!apply) {
  show('Would look up, nearest first', r.planned.map((c) => c.name));
  console.log(`\nAt most ${r.mostRequests} requests. Nothing was asked or written. Run again with --apply to do it.`);
} else {
  show('Saved, ready for the Event Week', r.saved);
  show('Saved, but still missing something', r.missingTee);
  show('No clear scorecard in the API', r.notFound);
  show('Too far out for the one area request', r.notReached);
  console.log(`\n${r.requests} requests made.${r.stopped ? ` Stopped early: ${r.stopped}` : ''}`);
  console.log('Compare the saved courses with real scorecards under Admin > Courses.');
}
process.exit(0);
