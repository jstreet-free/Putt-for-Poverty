import { useEffect, useState } from 'react';
import { collection, deleteField, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { Course, CourseRef, Lobby, LobbyMember } from '../types';
import { CourseTees, TeeKey, teeReady } from './tees';
import { refreshLeaderboards } from './roundsService';

export { AT_COURSE_M, distanceM, formatDistance, mapCourseShape, parsForLobby } from './courseMath';

// The Course List, client side. Courses are read straight from Firestore
// (public); adding one and looking at the map go through POST /api/courses;
// admins edit, check and delete directly (firestore.rules, courses).

export function lobbyCourse(lobby: Lobby): CourseRef | null {
  return lobby.course ?? lobby.club ?? null;
}

export function memberCourse(member?: LobbyMember | null): CourseRef | null {
  return member?.course ?? member?.club ?? null;
}

// The whole Course List, live. It is small (the charity's own courses), so
// one listener for everything is simpler than queries.
export function useCourses(): { courses: Course[]; byId: Map<string, Course>; loading: boolean } {
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => onSnapshot(collection(db, 'courses'), (snap) => {
    setCourses(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Course)).sort((a, b) => a.name.localeCompare(b.name)));
    setLoading(false);
  }, () => setLoading(false)), []);
  return { courses, byId: new Map(courses.map((c) => [c.id, c])), loading };
}

export function getCurrentPosition(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error("This browser can't share your location."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => reject(new Error(err.code === err.PERMISSION_DENIED
        ? 'Location access is off. Allow it in your browser, or search the list by name.'
        : "Couldn't get your location. Try again in a moment.")),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 },
    );
  });
}

// A golf course found on the map around a point (api/_lib/courseMap.ts).
export interface MapCourse {
  id: string;
  name: string;
  inside: boolean;
  distanceM: number;
  lat?: number;
  lng?: number;
  holePars: Record<number, number>;
}

async function post<T>(body: unknown): Promise<T> {
  const idToken = await auth.currentUser?.getIdToken();
  const res = await fetch('/api/courses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}) },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

export async function findMapCoursesNear(lat: number, lng: number): Promise<MapCourse[]> {
  return (await post<{ courses: MapCourse[] }>({ action: 'near', lat, lng })).courses;
}

export function addCourse(input: {
  name: string; holes: 9 | 18; pars: number[];
  postcode?: string; tees?: CourseTees; lat?: number; lng?: number; mapId?: string;
}) {
  return post<{ id: string; alreadyListed: boolean }>({ action: 'add', ...input });
}

// Finds a course's scorecard in the course API, once, and saves it to the
// Course List (api/_lib/courseLookup.ts).
export interface CoursePrefill { pars?: number[]; tees?: CourseTees }
export type LookupResult =
  | { status: 'found'; id: string }
  | { status: 'choose'; courses: { id: string; name: string }[] }
  | { status: 'wait'; seconds: number }
  | { status: 'form'; reason: 'not-found' | 'limit' | 'down'; prefill?: CoursePrefill };

const KEEP_TRYING_MS = 75_000;

// Asks again while the API's per-minute limit is on, for a short while. Any
// failure becomes 'form': a player can always enter the course themselves.
export async function lookupCourse(courseId: string, opts: { tee?: TeeKey; choice?: string } = {}, live: () => boolean = () => true): Promise<Exclude<LookupResult, { status: 'wait' }>> {
  const until = Date.now() + KEEP_TRYING_MS;
  for (;;) {
    let result: LookupResult;
    try {
      result = await post<LookupResult>({ action: 'lookup', courseId, ...opts });
    } catch (err) {
      console.warn('Course lookup failed:', err);
      return { status: 'form', reason: 'down' };
    }
    if (result.status !== 'wait') return result;
    const pause = Math.max(1, result.seconds) * 1000;
    if (!live() || Date.now() + pause > until) return { status: 'form', reason: 'limit' };
    await new Promise((r) => setTimeout(r, pause));
    if (!live()) return { status: 'form', reason: 'limit' };
  }
}

// For a chosen course that can't score this Tee yet: tries the lookup once.
// The course itself updates through the live Course List.
export function useTeeLookup(course: Course | undefined, tee: TeeKey): { looking: boolean; prefill?: CoursePrefill } {
  const [state, setState] = useState<{ id: string; looking: boolean; prefill?: CoursePrefill } | null>(null);
  const id = course && course.holes === 18 && !teeReady(course, tee) ? course.id : null;
  useEffect(() => {
    if (!id) return;
    let live = true;
    setState({ id, looking: true });
    lookupCourse(id, { tee }, () => live).then((r) => {
      if (live) setState({ id, looking: false, ...(r.status === 'form' && r.prefill ? { prefill: r.prefill } : {}) });
    });
    return () => { live = false; };
  }, [id, tee]);
  return state && state.id === id ? state : { looking: false };
}

type EditableCourse = Pick<Course, 'name' | 'holes' | 'pars' | 'checked' | 'postcode' | 'tees' | 'suggestedTees' | 'apiVersion' | 'lat' | 'lng'>;

// Admin only (the rules refuse anyone else). A field given as null is removed.
export async function updateCourse(id: string, changes: { [K in keyof EditableCourse]?: EditableCourse[K] | null }) {
  const checkedFields = changes.checked
    ? { checkedBy: auth.currentUser?.uid ?? '', checkedAt: new Date().toISOString(), apiVersion: deleteField() }
    : {};
  const fields = Object.fromEntries(
    Object.entries(changes).map(([key, value]) => [key, value === null ? deleteField() : value]),
  );
  await updateDoc(doc(db, 'courses', id), { ...fields, ...checkedFields });
  void refreshLeaderboards(); // its rounds may have points now
}

// Refused by the server while any round was played there.
export function deleteCourse(id: string) {
  return post<{ ok: true }>({ action: 'delete', courseId: id });
}
