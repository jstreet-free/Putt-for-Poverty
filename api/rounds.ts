import { verifyCaller } from './_lib/auth.js';
import { db, FieldValue, isAdminCaller } from './_lib/admin.js';
import { CourseDoc } from './_lib/courses.js';
import { HttpError, sendError } from './_lib/http.js';
import { isCompleteProfile, isValidHandicapIndex, verificationStatus, verifiedHandicap } from './_lib/profile.js';
import { RoundSubmission, parseRoundSubmission } from './_lib/rounds.js';
import { TeeKey, teeForGender, validateTee } from './_lib/tees.js';
import { rebuildBoards, refreshBoards } from './_lib/boardStore.js';
import { sendEmails } from './_lib/email.js';
import { eventWindow, submissionWindowError } from './_lib/roundRules.js';
import { ResultRound, buildRanking, inWeek } from './_lib/results.js';

// Rounds in the Event Week (CONTEXT.md: Round, Credit, Check-in, Approved
// Round, Rejected Round). POST { action, ... }:
//
//   'submit'  { courseId, datePlayed, strokes, cardPhotoUrl, markerName,
//               markerCdh?, igolfScreenshotUrl?, checkInId?,
//               courseDetails?, submissionId? }
//             A player sends a card. Takes one credit, and the Check-in if
//             one is given, in the same transaction that saves the round.
//   'resubmit' { roundId, ...the same }
//             A player sends back a round an admin asked them to fix. Takes
//             no credit and keeps the handicap it was first sent with.
//   'review'  { roundId, decision: 'approve' | 'fix' | 'reject' | 'handicap',
//               reason?, returnCredit?, handicapOverride? }   admin only
//             Approve, send back for a fix, reject (both with a reason the
//             player sees; a rejection also says whether the credit comes
//             back), or set a handicap index for this round.
//   'publish' {}   admin only. Writes the Published Results
//             (publishedResults/eventWeek): each Verified player's Best
//             Round, ranked. Publishing again replaces them.
//   'unpublish' {} admin only. Takes them down again.
//   'rebuild' {}   admin only. Works out the leaderboards again, after an
//             admin changes something they depend on (a course, the dates).
//   'verification' { userId }   admin only. Emails a player what an admin
//             just decided about their details, and rebuilds as above.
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
    if (body.action === 'resubmit') return res.status(200).json(await resubmit(caller.uid, body));
    if (['review', 'publish', 'unpublish', 'rebuild', 'verification'].includes(body.action)) {
      if (!(await isAdminCaller(caller))) throw new HttpError(403, 'Only an admin can do that.');
      if (body.action === 'review') return res.status(200).json(await review(caller.uid, body));
      if (body.action === 'publish') return res.status(200).json(await publish(caller.uid));
      if (body.action === 'rebuild') return res.status(200).json(await rebuildBoards());
      if (body.action === 'verification') return res.status(200).json(await tellVerification(body));
      return res.status(200).json(await unpublish());
    }
    throw new HttpError(400, "action must be 'submit', 'resubmit', 'review', 'publish', 'unpublish', 'rebuild' or 'verification'.");
  } catch (err) {
    sendError(res, err);
  }
}

type Tx = FirebaseFirestore.Transaction;

// The course a round was played on, read in the round's own transaction so
// it can't be deleted in between (api/courses.ts 'delete').
async function readCourse(tx: Tx, courseId: string): Promise<CourseDoc> {
  const snap = await tx.get(db.collection('courses').doc(courseId));
  if (!snap.exists) throw new HttpError(404, 'That course is not in the Course List.');
  const course = snap.data() as CourseDoc;
  if (course.holes !== 18) throw new HttpError(400, 'Event Week rounds are 18 holes: choose an 18-hole course.');
  return course;
}

// Keeps what the player copied from the scorecard for an admin to check, if
// the course still needs it. It never scores a round until an admin saves it.
function suggestTee(tx: Tx, course: CourseDoc, input: RoundSubmission, tee: TeeKey, roundId: string) {
  const details = input.courseDetails;
  if (!details || validateTee(course.tees?.[tee], course) === null || validateTee(details, course) !== null) return;
  tx.update(db.collection('courses').doc(input.courseId), {
    [`suggestedTees.${tee}`]: { ...details, roundId, at: new Date().toISOString() },
  });
}

// The check-in to copy onto a round; marks it used by that round.
async function readCheckIn(tx: Tx, checkInId: string | undefined, uid: string, roundId: string) {
  if (!checkInId) return null;
  const ref = db.collection('checkIns').doc(checkInId);
  const snap = await tx.get(ref);
  if (!snap.exists || snap.get('userId') !== uid) throw new HttpError(400, 'That check-in is not yours.');
  if (snap.get('roundId') && snap.get('roundId') !== roundId) {
    throw new HttpError(409, 'That check-in is already used by another round.');
  }
  return {
    ref,
    copy: { id: snap.id, lat: snap.get('lat') as number, lng: snap.get('lng') as number, at: snap.get('at').toDate().toISOString() as string },
  };
}

// Exported for test/rounds.emulator.ts.
export async function submit(uid: string, body: any) {
  const input = parseRoundSubmission(body, uid);

  const [settingsSnap, userSnap] = await Promise.all([
    db.collection('settings').doc('event').get(),
    db.collection('users').doc(uid).get(),
  ]);

  const windowError = submissionWindowError(settingsSnap.data(), input.datePlayed, Date.now());
  if (windowError) throw new HttpError(400, windowError);

  const user = userSnap.data();
  if (user?.status === 'suspended') throw new HttpError(403, 'Your account is suspended.');
  if (!isCompleteProfile(user)) throw new HttpError(400, 'Complete your profile before submitting a round.');
  const tee = teeForGender(user!.gender);
  if (!tee) throw new HttpError(400, 'Set your gender on your profile, so we know which tees you played.');
  const checkedHandicap = verifiedHandicap(user);

  const participantRef = db.collection('participants').doc(uid);
  const rounds = db.collection('rounds');
  const roundRef = input.submissionId ? rounds.doc(`${uid}_${input.submissionId}`.slice(0, 128)) : rounds.doc();

  await db.runTransaction(async (tx) => {
    // Sent before, and only the reply was lost: nothing more to do.
    if (input.submissionId && (await tx.get(roundRef)).exists) return;
    const course = await readCourse(tx, input.courseId);
    const participantSnap = await tx.get(participantRef);
    if (!participantSnap.exists) throw new HttpError(400, 'Complete your profile before submitting a round.');
    const left = (participantSnap.get('paidRounds') || 0) - (participantSnap.get('usedRounds') || 0);
    if (left < 1) throw new HttpError(402, 'Each round needs a credit. Buy one on your profile page, then submit again.');
    const checkIn = await readCheckIn(tx, input.checkInId, uid, roundRef.id);

    const now = new Date().toISOString();
    if (checkIn) tx.update(checkIn.ref, { roundId: roundRef.id });
    suggestTee(tx, course, input, tee, roundRef.id);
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
      ...(checkIn ? { checkIn: checkIn.copy } : {}),
      handicapIndex: user!.handicap, // the snapshot this round is scored with
      // What an admin had accepted by then, to flag a handicap changed since.
      ...(checkedHandicap !== null ? { verifiedHandicap: checkedHandicap } : {}),
      status: 'submitted',
      submittedAt: now,
    });
  });

  return { id: roundRef.id };
}

export async function resubmit(uid: string, body: any) {
  const roundId = roundIdOf(body);
  const input = parseRoundSubmission(body, uid);
  const settings = (await db.collection('settings').doc('event').get()).data();
  const roundRef = db.collection('rounds').doc(roundId);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(roundRef);
    if (!snap.exists || snap.get('userId') !== uid) throw new HttpError(404, 'No such round.');
    if (snap.get('status') !== 'needs_fix') throw new HttpError(409, "This round isn't waiting for a fix.");
    // An admin can ask for a fix after submissions close, so the deadline
    // doesn't apply; the day played must still be in the Event Week.
    const week = eventWindow(settings);
    if (input.datePlayed !== snap.get('datePlayed')) {
      const windowError = submissionWindowError(settings, input.datePlayed, Math.min(Date.now(), week?.deadline ?? Infinity));
      if (windowError) throw new HttpError(400, windowError);
    }
    const course = await readCourse(tx, input.courseId);
    const checkIn = await readCheckIn(tx, input.checkInId, uid, roundId);
    const oldCheckIn: string | undefined = snap.get('checkIn')?.id;

    if (oldCheckIn && oldCheckIn !== checkIn?.copy.id) {
      tx.update(db.collection('checkIns').doc(oldCheckIn), { roundId: FieldValue.delete() });
    }
    if (checkIn) tx.update(checkIn.ref, { roundId });
    suggestTee(tx, course, input, snap.get('tee'), roundId);
    const now = new Date().toISOString();
    tx.update(roundRef, {
      courseId: input.courseId,
      courseName: course.name,
      datePlayed: input.datePlayed,
      strokes: input.strokes,
      cardPhotoUrl: input.cardPhotoUrl,
      markerName: input.markerName,
      markerCdh: input.markerCdh ?? FieldValue.delete(),
      igolfScreenshotUrl: input.igolfScreenshotUrl ?? FieldValue.delete(),
      checkIn: checkIn?.copy ?? FieldValue.delete(),
      status: 'submitted',
      fix: FieldValue.delete(),
      // What it said before, so the admin checking it again sees the change.
      fixes: FieldValue.arrayUnion({
        reason: snap.get('fix')?.reason ?? '',
        sentBackAt: now,
        before: {
          courseName: snap.get('courseName'),
          datePlayed: snap.get('datePlayed'),
          strokes: snap.get('strokes'),
          markerName: snap.get('markerName'),
          cardPhotoUrl: snap.get('cardPhotoUrl'),
        },
      }),
      updatedAt: now,
    });
  });
  return { id: roundId };
}

function roundIdOf(body: any): string {
  const roundId = body?.roundId;
  if (typeof roundId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(roundId)) throw new HttpError(400, 'roundId is required.');
  return roundId;
}

export async function review(adminUid: string, body: any) {
  const roundId = roundIdOf(body);
  const decision = body?.decision;
  if (!['approve', 'fix', 'reject', 'handicap'].includes(decision)) {
    throw new HttpError(400, "decision must be 'approve', 'fix', 'reject' or 'handicap'.");
  }
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if ((decision === 'fix' || decision === 'reject') && (reason.length < 3 || reason.length > 300)) {
    throw new HttpError(400, 'Give the player a reason (3-300 characters).');
  }
  const returnCredit = body?.returnCredit === true;

  const roundRef = db.collection('rounds').doc(roundId);
  const now = new Date().toISOString();
  const round = await db.runTransaction(async (tx) => {
    const roundSnap = await tx.get(roundRef);
    if (!roundSnap.exists) throw new HttpError(404, 'No such round.');
    const status = roundSnap.get('status');
    // A rejection is final: its credit may already be back with the player.
    if (status === 'rejected') throw new HttpError(409, 'This round was rejected; that can\'t be changed.');

    if (decision === 'handicap') {
      const override = body?.handicapOverride;
      if (override !== null && !isValidHandicapIndex(override)) throw new HttpError(400, 'A handicap index runs from -10 to 54.');
      tx.update(roundRef, { handicapOverride: override === null ? FieldValue.delete() : override, updatedAt: now });
    } else if (decision === 'reject') {
      tx.update(roundRef, {
        status: 'rejected',
        fix: FieldValue.delete(),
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
    } else {
      if (status !== 'submitted') {
        throw new HttpError(409, status === 'approved' ? 'This round is already approved.' : 'The player is still fixing this round.');
      }
      tx.update(roundRef, {
        ...(decision === 'approve' ? { status: 'approved' } : { status: 'needs_fix', fix: { reason, at: now } }),
        reviewedBy: adminUid,
        reviewedAt: now,
      });
    }
    return { userId: roundSnap.get('userId') as string, courseName: roundSnap.get('courseName') as string, was: status as string };
  });

  // Only decisions that change who counts for what touch the leaderboards.
  if (decision === 'approve' || (round.was === 'approved' && decision !== 'fix')) await refreshBoards();
  const { courseName } = round;
  const key = `round-${roundId}-${now}`;
  if (decision === 'approve') await sendEmails([round.userId], { kind: 'round-approved', courseName }, key);
  if (decision === 'fix') await sendEmails([round.userId], { kind: 'round-fix', courseName, reason }, key);
  if (decision === 'reject') await sendEmails([round.userId], { kind: 'round-rejected', courseName, reason, creditReturned: returnCredit }, key);
  return { ok: true };
}

// The admin's browser has just saved the decision (src/lib/verification.ts);
// what the email says is read back from the player's record, not sent.
export async function tellVerification(body: any) {
  const userId = body?.userId;
  if (typeof userId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(userId)) throw new HttpError(400, 'userId is required.');
  const user = (await db.collection('users').doc(userId).get()).data();
  const status = verificationStatus(user);
  await refreshBoards();
  const key = `verification-${userId}-${user?.verification?.reviewedAt ?? ''}`;
  if (status === 'verified') await sendEmails([userId], { kind: 'verified' }, key);
  if (status === 'rejected') await sendEmails([userId], { kind: 'not-verified', reason: String(user?.verification?.reason || '') }, key);
  return { ok: true };
}

const RESULTS_DOC = 'publishedResults/eventWeek';

export async function publish(adminUid: string) {
  const [roundSnaps, settingsSnap] = await Promise.all([
    db.collection('rounds').where('status', '==', 'approved').get(),
    db.collection('settings').doc('event').get(),
  ]);
  const week = eventWindow(settingsSnap.data());
  const rounds = roundSnaps.docs.map((d) => ({ id: d.id, ...d.data() } as ResultRound));

  const userIds = [...new Set(rounds.map((r) => r.userId))];
  const courseIds = [...new Set(rounds.map((r) => r.courseId))];
  const [userSnaps, courseSnaps] = await Promise.all([
    userIds.length ? db.getAll(...userIds.map((id) => db.collection('users').doc(id))) : Promise.resolve([]),
    courseIds.length ? db.getAll(...courseIds.map((id) => db.collection('courses').doc(id))) : Promise.resolve([]),
  ]);
  const players = new Map(userSnaps.filter((d) => d.exists).map((d) => [d.id, d.data() as any]));
  const courses = new Map(courseSnaps.filter((d) => d.exists).map((d) => [d.id, d.data() as any]));

  const { rows, unverified } = buildRanking({ rounds, players, courses, week, verifiedOnly: true });
  const publishedAt = new Date().toISOString();
  const batch = db.batch();
  batch.set(db.doc(RESULTS_DOC), {
    publishedAt,
    publishedBy: adminUid,
    rows: rows.map(({ bestRoundId, verified, ...row }) => row),
  });
  batch.set(db.collection('settings').doc('event'), { resultsPublishedAt: publishedAt }, { merge: true });
  // Players hear about it the first time an event's results go up, not when
  // an admin corrects and publishes again.
  const eventKey = week?.startDay ?? '';
  const firstTime = settingsSnap.get('resultsEmailedFor') !== eventKey;
  if (firstTime) batch.set(db.collection('settings').doc('event'), { resultsEmailedFor: eventKey }, { merge: true });
  await batch.commit();
  if (firstTime) {
    const played = [...new Set(rounds.filter((r) => inWeek(r.datePlayed, week)).map((r) => r.userId))];
    await sendEmails(played, { kind: 'results' }, `results-${publishedAt}`);
  }

  return { publishedAt, count: rows.length, unverified: unverified.map((id) => players.get(id)?.name || id) };
}

export async function unpublish() {
  const batch = db.batch();
  batch.delete(db.doc(RESULTS_DOC));
  batch.set(db.collection('settings').doc('event'), { resultsPublishedAt: FieldValue.delete() }, { merge: true });
  await batch.commit();
  return { ok: true };
}
