import { VerifiedCaller, verifyCaller } from './_lib/auth.js';
import { db, isAdminCaller } from './_lib/admin.js';
import { findMapCoursesNear } from './_lib/courseMap.js';
import { CourseDoc, parseNewCourse } from './_lib/courses.js';
import { Deps, lookupCourse } from './_lib/courseLookup.js';
import { HttpError, sendError } from './_lib/http.js';

// The Course List's server side. POST { action, ... }:
//
//   'near'  { lat, lng }  golf courses on the map around a point, to pick one
//                         to add. The only place the app asks the map.
//   'add'   { name, holes, pars, postcode?, tees?, lat?, lng?, mapId? }
//                         adds a course. From a
//                         player it is an Unchecked Course, usable at once;
//                         from an admin it is checked. A map course already
//                         in the list is returned rather than added twice.
//
//   'lookup' { courseId, tee?, choice? }
//                         finds a course's scorecard in the course API and
//                         saves it to the list, once (_lib/courseLookup.ts).
//                         Only ids are taken from the request; names and
//                         places come from our own data.
//
//   'delete' { courseId }  admin only. Refused while any round was played there:
//                         without its course a round has no points.
//
// Checking and editing courses are admin writes straight to Firestore (see
// firestore.rules, courses).
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const caller = await verifyCaller(req);
    if (!caller) throw new HttpError(401, 'Unauthorized');
    const body = req.body || {};

    if (body.action === 'near') {
      const lat = Number(body.lat), lng = Number(body.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        throw new HttpError(400, 'lat and lng are required.');
      }
      const courses = await findMapCoursesNear(lat, lng);
      return res.status(200).json({ courses: courses.slice(0, 8) });
    }

    if (body.action === 'add') {
      const input = parseNewCourse(body);
      const admin = await isAdminCaller(caller);
      const [participantSnap, userSnap] = await Promise.all([
        db.collection('participants').doc(caller.uid).get(),
        db.collection('users').doc(caller.uid).get(),
      ]);
      if (!admin && !participantSnap.exists) {
        throw new HttpError(403, 'Only registered players can add a course.');
      }
      const addedByName = participantSnap.data()?.name || userSnap.data()?.name || 'Player';

      const ref = input.mapId ? db.collection('courses').doc(input.mapId) : db.collection('courses').doc();
      const result = await db.runTransaction(async (tx) => {
        const existing = await tx.get(ref);
        if (existing.exists) return { id: ref.id, alreadyListed: true };
        const doc: CourseDoc = {
          name: input.name,
          holes: input.holes,
          pars: input.pars,
          checked: admin,
          source: input.mapId ? 'map' : 'typed',
          ...(input.postcode ? { postcode: input.postcode } : {}),
          ...(input.tees ? { tees: input.tees } : {}),
          ...(input.lat !== undefined ? { lat: input.lat, lng: input.lng } : {}),
          addedBy: caller.uid,
          addedByName,
          createdAt: new Date().toISOString(),
          ...(admin ? { checkedBy: caller.uid, checkedAt: new Date().toISOString() } : {}),
        };
        tx.set(ref, doc);
        return { id: ref.id, alreadyListed: false };
      });
      return res.status(200).json(result);
    }

    if (body.action === 'lookup') {
      return res.status(200).json(await lookup(caller, body));
    }

    if (body.action === 'delete') {
      if (!(await isAdminCaller(caller))) throw new HttpError(403, 'Only an admin can do that.');
      return res.status(200).json(await deleteCourse(body.courseId));
    }

    throw new HttpError(400, "action must be 'near', 'add', 'lookup' or 'delete'.");
  } catch (err) {
    sendError(res, err);
  }
}

// Exported for test/courseLookup.emulator.ts.
export async function lookup(caller: VerifiedCaller, body: any, deps?: Deps) {
  const admin = await isAdminCaller(caller);
  if (!admin && !(await db.collection('participants').doc(caller.uid).get()).exists) {
    throw new HttpError(403, 'Only registered players can look up a course.');
  }
  return lookupCourse(admin ? null : caller.uid, body, deps);
}

// Exported for test/rounds.emulator.ts. Reads the course's rounds in the same
// transaction, so one submitted at that moment still stops it.
export async function deleteCourse(courseId: unknown) {
  if (typeof courseId !== 'string' || !courseId || courseId.length > 200 || courseId.includes('/')) {
    throw new HttpError(400, 'courseId is required.');
  }
  const ref = db.collection('courses').doc(courseId);
  await db.runTransaction(async (tx) => {
    const [, rounds] = await Promise.all([tx.get(ref), tx.get(db.collection('rounds').where('courseId', '==', courseId))]);
    if (rounds.size > 0) {
      throw new HttpError(409, `${rounds.size} round${rounds.size === 1 ? ' was' : 's were'} played here, so this course can't be deleted. Those rounds would lose their points.`);
    }
    tx.delete(ref);
  });
  return { ok: true };
}
