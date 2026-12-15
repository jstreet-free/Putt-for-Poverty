// The Course List's pure helpers: no Firebase, so tests can load them.

// Mirror of api/_lib/courses.ts parsForLobby(): keep the two identical.
// A 9-hole course in an 18-hole lobby is played twice round; an 18-hole
// course in a 9-hole lobby is its front nine.
export function parsForLobby(course: { holes: 9 | 18; pars: number[] }, holes: 9 | 18): number[] {
  if (course.holes === holes) return course.pars;
  if (course.holes === 9) return [...course.pars, ...course.pars];
  return course.pars.slice(0, 9);
}

export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

export function formatDistance(meters: number): string {
  return meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${(meters / 1000).toFixed(1)} km`;
}

// Within this distance of a listed course's centre, a player is taken to be
// playing it (a large 18-hole course spans 1-1.5 km).
export const AT_COURSE_M = 1500;

// How many holes a map course has, and its par for each where the map has
// one. A course with most of a front nine and at most a couple of holes
// numbered 10+ (strays from a neighbouring course) is a 9-hole course.
export function mapCourseShape(holePars: Record<number, number>): { holes: 9 | 18; pars: (number | null)[]; known: number } {
  const mapped = Object.keys(holePars).map(Number);
  const front = mapped.filter((h) => h <= 9).length;
  const back = mapped.filter((h) => h >= 10 && h <= 18).length;
  const holes: 9 | 18 = front >= 5 && back <= 2 ? 9 : 18;
  const pars = Array.from({ length: holes }, (_, i) => holePars[i + 1] ?? null);
  return { holes, pars, known: pars.filter((p) => p !== null).length };
}

