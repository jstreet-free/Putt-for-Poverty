import { verifyCaller } from './_lib/auth.js';
import { db, isAdminCaller } from './_lib/admin.js';
import { findMapCoursesNear } from './_lib/courseMap.js';
import { CourseDoc, parseNewCourse } from './_lib/courses.js';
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
// Checking, editing and deleting courses are admin writes straight to
// Firestore (see firestore.rules, courses).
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

    throw new HttpError(400, "action must be 'near' or 'add'.");
  } catch (err) {
    sendError(res, err);
  }
}
