import { verifyCaller } from '../auth.js';
import { db, FieldValue, isAdminCaller } from '../admin.js';
import { loadCourse } from '../courses.js';
import { parsForLobby } from '../courses.js';
import { HttpError, sendError } from '../http.js';
import { DEFAULT_PAR } from '../scoring.js';

// Every course change in a lobby, while it is scheduled or live. The course
// always comes from the Course List; its pars are copied onto the lobby or
// member, so editing the course later never changes a round in progress.
//
//   target 'event'    the lobby's course: what everyone without a Player
//                     Course plays. The host, until someone playing it has
//                     entered a score; an admin at any time.
//   target 'player'   one player's Player Course. The player, until they have
//                     entered a score; an admin at any time, and then the
//                     leaderboard shows the change. courseId null = back to
//                     the event's course.
//   target 'everyone' admin only: sets the event course and clears every
//                     Player Course (or Team Course), so the whole field plays one card.
//   target 'team'     team lobbies: a Team Course, which every member of the
//                     team plays. A team member or the host until the team
//                     has a score; an admin at any time. courseId null = the
//                     event's course. (Team lobbies have no Player Courses.)
//
// courseId null on 'event' goes back to par 4 on every hole (no course yet).
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const caller = await verifyCaller(req);
    if (!caller) throw new HttpError(401, 'Unauthorized');

    const { lobbyId, target = 'event', userId, courseId } = req.body || {};
    if (typeof lobbyId !== 'string' || !lobbyId) throw new HttpError(400, 'lobbyId is required.');
    if (!['event', 'player', 'everyone', 'team'].includes(target)) {
      throw new HttpError(400, "target must be 'event', 'player', 'team' or 'everyone'.");
    }

    const lobbyRef = db.collection('lobbies').doc(lobbyId);
    const lobbySnap = await lobbyRef.get();
    if (!lobbySnap.exists) throw new HttpError(404, 'Lobby not found.');
    const lobby = lobbySnap.data()!;
    if (lobby.status !== 'scheduled' && lobby.status !== 'live') {
      throw new HttpError(409, 'The course can only be changed before or during the event.');
    }
    const holes = lobby.holes as 9 | 18;
    const admin = await isAdminCaller(caller);

    const chosen = courseId === null ? null : await loadCourse(courseId);
    const pars = chosen ? parsForLobby(chosen.course, holes) : Array.from({ length: holes }, () => DEFAULT_PAR);

    // Who has entered at least one score: players' scorecards, or in a team
    // event the teams' cards (keyed by team id).
    const teamEvent = !!lobby.format && lobby.format !== 'individual';
    const cardsSnap = await lobbyRef.collection(teamEvent ? 'teamCards' : 'scorecards').get();
    const scored = new Set(cardsSnap.docs.filter((d) => Object.keys(d.data().strokes || {}).length > 0).map((d) => d.id));

    if (teamEvent && target === 'player') {
      throw new HttpError(400, 'In a team event the whole team plays one course: change the team\'s course instead.');
    }

    if (target === 'team') {
      if (!teamEvent) throw new HttpError(400, 'This lobby has no teams.');
      const teamRef = lobbyRef.collection('teams').doc(String(req.body.teamId || '-'));
      if (!(await teamRef.get()).exists) throw new HttpError(404, 'Team not found.');
      const me = (await lobbyRef.collection('members').doc(caller.uid).get()).data();
      const allowed = admin || lobby.creatorId === caller.uid || me?.teamId === teamRef.id;
      if (!allowed) throw new HttpError(403, "Only the team, the host or an admin can change the team's course.");
      if (!admin && scored.has(teamRef.id)) {
        throw new HttpError(409, 'This team has entered a score, so only an admin can change its course now.');
      }
      await teamRef.update({
        course: chosen ? chosen.ref : FieldValue.delete(),
        pars: chosen ? pars : FieldValue.delete(),
        ...(scored.has(teamRef.id) ? { courseChangedByAdmin: true } : {}),
      });
      return res.status(200).json({ ok: true });
    }

    if (target === 'player') {
      const playerId = typeof userId === 'string' && userId ? userId : caller.uid;
      if (!admin && playerId !== caller.uid) {
        throw new HttpError(403, "Only an admin can change another player's course.");
      }
      if (!admin && scored.has(playerId)) {
        throw new HttpError(409, "You've already entered a score, so only an admin can change your course now.");
      }
      const memberRef = lobbyRef.collection('members').doc(playerId);
      if (!(await memberRef.get()).exists) {
        throw new HttpError(404, playerId === caller.uid ? "You're not in this lobby." : "That player isn't in this lobby.");
      }
      const changedAfterScoring = scored.has(playerId);
      await memberRef.update({
        course: chosen ? chosen.ref : FieldValue.delete(),
        pars: chosen ? pars : FieldValue.delete(),
        club: FieldValue.delete(), // pre-Course-List field
        ...(changedAfterScoring ? { courseChangedByAdmin: true } : {}),
      });
      return res.status(200).json({ ok: true });
    }

    if (target === 'everyone' && !admin) {
      throw new HttpError(403, 'Only an admin can put everyone on one course.');
    }
    if (target === 'event' && !admin) {
      if (lobby.creatorId !== caller.uid) throw new HttpError(403, 'Only the host can change the event course.');
      const onEventCourse = teamEvent
        ? (await lobbyRef.collection('teams').get()).docs.filter((t) => !t.data().pars).map((t) => t.id)
        : (await lobbyRef.collection('members').get()).docs.filter((m) => !m.data().pars).map((m) => m.id);
      if (onEventCourse.some((id) => scored.has(id))) {
        throw new HttpError(409, 'Someone playing the event course has entered a score, so only an admin can change it now.');
      }
    }

    const lobbyUpdate = {
      course: chosen ? chosen.ref : FieldValue.delete(),
      pars,
      club: FieldValue.delete(),
      updatedAt: new Date(),
    };
    const batch = db.batch();
    batch.update(lobbyRef, lobbyUpdate);
    // In a team event the "players" here are the teams.
    const membersSnap = await lobbyRef.collection(teamEvent ? 'teams' : 'members').get();
    for (const m of membersSnap.docs) {
      const onEvent = target === 'everyone' || !m.data().pars;
      if (target === 'everyone') {
        batch.update(m.ref, { course: FieldValue.delete(), pars: FieldValue.delete(), club: FieldValue.delete() });
      }
      if (onEvent && scored.has(m.id)) batch.update(m.ref, { courseChangedByAdmin: true });
    }
    await batch.commit();
    res.status(200).json({ ok: true });
  } catch (err) {
    sendError(res, err);
  }
}
