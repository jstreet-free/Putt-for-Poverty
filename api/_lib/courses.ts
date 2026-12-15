import { db } from './admin.js';
import { HttpError } from './http.js';
import { validatePars } from './scoring.js';

// The Course List (courses/{id}): every par a lobby or player plays to comes
// from one of these. See CONTEXT.md (Course, Course List, Unchecked Course).
// Mirror of src/lib/courses.ts for the parts both sides need: keep the two
// parsForLobby() identical.

export interface CourseDoc {
  name: string;
  holes: 9 | 18;
  pars: number[];        // one per hole, always complete
  checked: boolean;      // an admin has confirmed the pars
  source: 'map' | 'typed';
  lat?: number;
  lng?: number;
  addedBy: string;
  addedByName: string;
  createdAt: string;
  checkedBy?: string;
  checkedAt?: string;
}

// What a lobby or member stores about its course; the pars are copied next
// to it, so a later edit to the course never changes a round in progress.
export interface CourseRef {
  id: string;
  name: string;
}

// A course's par for a lobby's holes. A 9-hole course in an 18-hole lobby is
// played twice round; an 18-hole course in a 9-hole lobby is its front nine.
export function parsForLobby(course: { holes: 9 | 18; pars: number[] }, holes: 9 | 18): number[] {
  if (course.holes === holes) return course.pars;
  if (course.holes === 9) return [...course.pars, ...course.pars];
  return course.pars.slice(0, 9);
}

export async function loadCourse(courseId: unknown): Promise<{ ref: CourseRef; course: CourseDoc }> {
  if (typeof courseId !== 'string' || !courseId || courseId.length > 200) {
    throw new HttpError(400, 'courseId is required.');
  }
  const snap = await db.collection('courses').doc(courseId).get();
  if (!snap.exists) throw new HttpError(404, 'That course is not in the Course List.');
  const course = snap.data() as CourseDoc;
  return { ref: { id: snap.id, name: course.name }, course };
}

// A new course as sent by a player or admin: a name, 9 or 18 holes, and a
// par for every hole. Where it came from on the map is optional.
export function parseNewCourse(body: any): { name: string; holes: 9 | 18; pars: number[]; lat?: number; lng?: number; mapId?: string } {
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (name.length < 3 || name.length > 120) throw new HttpError(400, 'Course name must be 3-120 characters.');
  const holes = body?.holes;
  if (holes !== 9 && holes !== 18) throw new HttpError(400, 'A course has 9 or 18 holes.');
  const parError = validatePars(body?.pars, holes);
  if (parError) throw new HttpError(400, parError);
  const lat = Number(body?.lat), lng = Number(body?.lng);
  const hasPoint = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const mapId = typeof body?.mapId === 'string' && /^osm-[a-z]+-\d+(-[a-z0-9-]+)?$/.test(body.mapId) ? body.mapId : undefined;
  return { name, holes, pars: body.pars, ...(hasPoint ? { lat, lng } : {}), ...(mapId ? { mapId } : {}) };
}
