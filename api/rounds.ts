import { verifyCaller } from './_lib/auth.js';
import { db, FieldValue, isAdminCaller } from './_lib/admin.js';
import { loadCourse } from './_lib/courses.js';
import { HttpError, sendError } from './_lib/http.js';
import { isCompleteProfile, isValidHandicapIndex } from './_lib/profile.js';
import { submissionWindowError } from './_lib/roundRules.js';
import { parseRoundSubmission } from './_lib/rounds.js';
import { teeForGender } from './_lib/tees.js';
import { ResultRound, buildRanking } from './_lib/results.js';

// Rounds in the Event Week (CONTEXT.md: Round, Credit, Check-in, Approved
// Round, Rejected Round). POST { action, ... }:
//
//   'submit'  { courseId, datePlayed, strokes, cardPhotoUrl, markerName,
//               markerCdh?, igolfScreenshotUrl?, checkInId? }
//             A player sends a card. Takes one credit, and the Check-in if
//             one is given, in the same transaction that saves the round.
//   'review'  { roundId, decision: 'approve' | 'reject' | 'handicap',
//               reason?, returnCredit?, handicapOverride? }   admin only
//             Approve, reject (with a reason the player sees, and whether
//             the credit comes back), or set a handicap index for this round.
//   'publish' {}   admin only. Writes the Published Results
//             (publishedResults/eventWeek): each Verified player's Best
//             Round, ranked. Publishing again replaces them.
//   'unpublish' {} admin only. Takes them down again.
//
// Clients can't write rounds/ at all (firestore.rules); points are never
// stored, only worked out from the round and its course.
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const caller = await verifyCaller(req);
    if (!caller) throw new HttpError(401, 'Unauthorized');
    const body = req.body || {};

    if (body.action === 'submit') return res.status(200).json(await submit(caller.uid, body));
    if (['review', 'publish', 'unpublish'].includes(body.action)) {
      if (!(await isAdminCaller(caller))) throw new HttpError(403, 'Only an admin can do that.');
      if (body.action === 'review') return res.status(200).json(await review(caller.uid, body));
      if (body.action === 'publish') return res.status(200).json(await publish(caller.uid));
      return res.status(200).json(await unpublish());
    }
    throw new HttpError(400, "action must be 'submit', 'review', 'publish' or 'unpublish'.");
  } catch (err) {
    sendError(res, err);
  }
}

// Exported for test/rounds.emulator.ts.
export async function submit(uid: string, body: any) {
  const input = parseRoundSubmission(body, uid);

  const [settingsSnap, userSnap, { course }] = await Promise.all([
    db.collection('settings').doc('event').get(),
    db.collection('users').doc(uid).get(),
    loadCourse(input.courseId),
  ]);

  const windowError = submissionWindowError(settingsSnap.data(), input.datePlayed, Date.now());
  if (windowError) throw new HttpError(400, windowError);

  const user = userSnap.data();
  if (user?.status === 'suspended') throw new HttpError(403, 'Your account is suspended.');
  if (!isCompleteProfile(user)) throw new HttpError(400, 'Complete your profile before submitting a round.');
  const tee = teeForGender(user!.gender);
  if (!tee) throw new HttpError(400, 'Set your gender on your profile, so we know which tees you played.');
  if (course.holes !== 18) throw new HttpError(400, 'Event Week rounds are 18 holes: choose an 18-hole course.');

  const participantRef = db.collection('participants').doc(uid);
  const roundRef = db.collection('rounds').doc();
  const checkInRef = input.checkInId ? db.collection('checkIns').doc(input.checkInId) : null;

  await db.runTransaction(async (tx) => {
    const [participantSnap, checkInSnap] = await Promise.all([
      tx.get(participantRef),
      checkInRef ? tx.get(checkInRef) : Promise.resolve(null),
    ]);
    if (!participantSnap.exists) throw new HttpError(400, 'Complete your profile before submitting a round.');
    const left = (participantSnap.get('paidRounds') || 0) - (participantSnap.get('usedRounds') || 0);
    if (left < 1) throw new HttpError(402, 'Each round needs a credit. Buy one on your profile page, then submit again.');

    let checkIn: { id: string; lat: number; lng: number; at: string } | undefined;
    if (checkInRef && checkInSnap) {
      if (!checkInSnap.exists || checkInSnap.get('userId') !== uid) throw new HttpError(400, 'That check-in is not yours.');
      if (checkInSnap.get('roundId')) throw new HttpError(409, 'That check-in is already used by another round.');
      checkIn = {
        id: checkInSnap.id,
        lat: checkInSnap.get('lat'),
        lng: checkInSnap.get('lng'),
        at: checkInSnap.get('at').toDate().toISOString(),
      };
      tx.update(checkInRef, { roundId: roundRef.id });
    }

    const now = new Date().toISOString();
    tx.update(participantRef, { usedRounds: FieldValue.increment(1), updatedAt: now });
    tx.set(roundRef, {
      userId: uid,
      playerName: user!.name,
      courseId: input.courseId,
      courseName: course.name,
      tee,
      datePlayed: input.datePlayed,
      strokes: input.strokes,
      cardPhotoUrl: input.cardPhotoUrl,
      markerName: input.markerName,
      ...(input.markerCdh ? { markerCdh: input.markerCdh } : {}),
      ...(input.igolfScreenshotUrl ? { igolfScreenshotUrl: input.igolfScreenshotUrl } : {}),
      ...(checkIn ? { checkIn } : {}),
      handicapIndex: user!.handicap, // the snapshot this round is scored with
      status: 'submitted',
      submittedAt: now,
    });
  });

  return { id: roundRef.id };
}

export async function review(adminUid: string, body: any) {
  const roundId = body?.roundId;
  if (typeof roundId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(roundId)) throw new HttpError(400, 'roundId is required.');
  const decision = body?.decision;
  if (!['approve', 'reject', 'handicap'].includes(decision)) {
    throw new HttpError(400, "decision must be 'approve', 'reject' or 'handicap'.");
  }

  const roundRef = db.collection('rounds').doc(roundId);
  await db.runTransaction(async (tx) => {
    const roundSnap = await tx.get(roundRef);
    if (!roundSnap.exists) throw new HttpError(404, 'No such round.');
    // A rejection is final: its credit may already be back with the player.
    if (roundSnap.get('status') === 'rejected') throw new HttpError(409, 'This round was rejected; that can\'t be changed.');
    const now = new Date().toISOString();

    if (decision === 'approve') {
      tx.update(roundRef, { status: 'approved', reviewedBy: adminUid, reviewedAt: now });
      return;
    }

    if (decision === 'handicap') {
      const override = body?.handicapOverride;
      if (override !== null && !isValidHandicapIndex(override)) throw new HttpError(400, 'A handicap index runs from -10 to 54.');
      tx.update(roundRef, { handicapOverride: override === null ? FieldValue.delete() : override, updatedAt: now });
      return;
    }

    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < 3 || reason.length > 300) throw new HttpError(400, 'Give the player a reason (3-300 characters).');
    const returnCredit = body?.returnCredit === true;
    tx.update(roundRef, {
      status: 'rejected',
      rejection: { reason, creditReturned: returnCredit },
      reviewedBy: adminUid,
      reviewedAt: now,
    });
    if (returnCredit) {
      tx.update(db.collection('participants').doc(roundSnap.get('userId')), {
        usedRounds: FieldValue.increment(-1),
        updatedAt: now,
      });
    }
  });

  return { ok: true };
}

const RESULTS_DOC = 'publishedResults/eventWeek';

export async function publish(adminUid: string) {
  const roundSnaps = await db.collection('rounds').where('status', '==', 'approved').get();
  const rounds = roundSnaps.docs.map((d) => ({ id: d.id, ...d.data() } as ResultRound));

  const userIds = [...new Set(rounds.map((r) => r.userId))];
  const courseIds = [...new Set(rounds.map((r) => r.courseId))];
  const [userSnaps, courseSnaps] = await Promise.all([
    userIds.length ? db.getAll(...userIds.map((id) => db.collection('users').doc(id))) : Promise.resolve([]),
    courseIds.length ? db.getAll(...courseIds.map((id) => db.collection('courses').doc(id))) : Promise.resolve([]),
  ]);
  const players = new Map(userSnaps.filter((d) => d.exists).map((d) => [d.id, d.data() as any]));
  const courses = new Map(courseSnaps.filter((d) => d.exists).map((d) => [d.id, d.data() as any]));

  const { rows, unverified } = buildRanking({ rounds, players, courses, verifiedOnly: true });
  const publishedAt = new Date().toISOString();
  const batch = db.batch();
  batch.set(db.doc(RESULTS_DOC), {
    publishedAt,
    publishedBy: adminUid,
    rows: rows.map(({ bestRoundId, verified, ...row }) => row),
  });
  batch.set(db.collection('settings').doc('event'), { resultsPublishedAt: publishedAt }, { merge: true });
  await batch.commit();

  return { publishedAt, count: rows.length, unverified: unverified.map((id) => players.get(id)?.name || id) };
}

export async function unpublish() {
  const batch = db.batch();
  batch.delete(db.doc(RESULTS_DOC));
  batch.set(db.collection('settings').doc('event'), { resultsPublishedAt: FieldValue.delete() }, { merge: true });
  await batch.commit();
  return { ok: true };
}
