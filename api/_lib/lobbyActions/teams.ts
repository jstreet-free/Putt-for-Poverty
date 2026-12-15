import { verifyCaller } from '../auth.js';
import { db, FieldValue, isAdminCaller } from '../admin.js';
import { HttpError, sendError } from '../http.js';
import { isTeamFormat, scramblePlayingHandicap, TEAM_FORMATS } from '../teamScoring.js';

// Team actions for a team lobby (lobby.format other than 'individual').
// Teams live in lobbies/{id}/teams/{teamId}; a member's team is
// members/{uid}.teamId. Players choose their team before Start; the host or
// an admin can move anyone. Teams are locked at Start (start-lobby.ts).
//
//   team-create   { lobbyId, name }              any member; creates an empty team
//   team-assign   { lobbyId, teamId|null, userId? }  yourself, or anyone (host/admin)
//   team-rename   { lobbyId, teamId, name }      a team member, the host or an admin
//   team-delete   { lobbyId, teamId }            the host or an admin, or anyone if it's empty
//   team-balance  { lobbyId, size? }             host/admin: new teams of up to `size`, by handicap
//   set-handicap  { lobbyId, userId, handicap|null }  admin: this event only

async function context(req: any) {
  const caller = await verifyCaller(req);
  if (!caller) throw new HttpError(401, 'Unauthorized');
  const { lobbyId } = req.body || {};
  if (typeof lobbyId !== 'string' || !lobbyId) throw new HttpError(400, 'lobbyId is required.');
  const lobbyRef = db.collection('lobbies').doc(lobbyId);
  const lobbySnap = await lobbyRef.get();
  if (!lobbySnap.exists) throw new HttpError(404, 'Lobby not found.');
  const lobby = lobbySnap.data()!;
  if (!isTeamFormat(lobby.format)) throw new HttpError(409, 'This lobby is not a team event.');
  const admin = await isAdminCaller(caller);
  const isHost = lobby.creatorId === caller.uid;
  const format = TEAM_FORMATS[lobby.format];
  return { caller, lobbyRef, lobby, admin, canManage: admin || isHost, format };
}

function requireScheduled(lobby: any) {
  if (lobby.status !== 'scheduled') throw new HttpError(409, 'Teams are locked once the event has started.');
}

function teamName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (name.length < 1 || name.length > 40) throw new HttpError(400, 'Team name must be 1-40 characters.');
  return name;
}

function wrap(fn: (req: any) => Promise<unknown>) {
  return async (req: any, res: any) => {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    try { res.status(200).json(await fn(req)); } catch (err) { sendError(res, err); }
  };
}

export const teamCreate = wrap(async (req) => {
  const { caller, lobbyRef, lobby, admin } = await context(req);
  requireScheduled(lobby);
  if (!admin && !(await lobbyRef.collection('members').doc(caller.uid).get()).exists) {
    throw new HttpError(403, 'Join the lobby first.');
  }
  const ref = await lobbyRef.collection('teams').add({ name: teamName(req.body.name), createdBy: caller.uid, createdAt: new Date().toISOString() });
  return { id: ref.id };
});

export const teamAssign = wrap(async (req) => {
  const { caller, lobbyRef, lobby, canManage, format } = await context(req);
  requireScheduled(lobby);
  const { teamId, userId } = req.body;
  const playerId = typeof userId === 'string' && userId ? userId : caller.uid;
  if (playerId !== caller.uid && !canManage) throw new HttpError(403, 'Only the host or an admin can move another player.');
  const memberRef = lobbyRef.collection('members').doc(playerId);

  await db.runTransaction(async (tx) => {
    const memberSnap = await tx.get(memberRef);
    if (!memberSnap.exists) throw new HttpError(404, "That player isn't in this lobby.");
    if (teamId === null) {
      tx.update(memberRef, { teamId: FieldValue.delete() });
      return;
    }
    if (typeof teamId !== 'string' || !teamId) throw new HttpError(400, 'teamId is required.');
    const teamSnap = await tx.get(lobbyRef.collection('teams').doc(teamId));
    if (!teamSnap.exists) throw new HttpError(404, 'Team not found.');
    const inTeam = await tx.get(lobbyRef.collection('members').where('teamId', '==', teamId));
    const others = inTeam.docs.filter((d) => d.id !== playerId).length;
    if (others >= format.maxSize) throw new HttpError(409, `A ${format.label} team has at most ${format.maxSize} players.`);
    tx.update(memberRef, { teamId });
  });
  return { ok: true };
});

export const teamRename = wrap(async (req) => {
  const { caller, lobbyRef, lobby, canManage } = await context(req);
  requireScheduled(lobby);
  const teamRef = lobbyRef.collection('teams').doc(String(req.body.teamId || '-'));
  if (!(await teamRef.get()).exists) throw new HttpError(404, 'Team not found.');
  const me = (await lobbyRef.collection('members').doc(caller.uid).get()).data();
  if (!canManage && me?.teamId !== teamRef.id) throw new HttpError(403, 'Only the team, the host or an admin can rename it.');
  await teamRef.update({ name: teamName(req.body.name) });
  return { ok: true };
});

export const teamDelete = wrap(async (req) => {
  const { lobbyRef, lobby, canManage } = await context(req);
  requireScheduled(lobby);
  const teamRef = lobbyRef.collection('teams').doc(String(req.body.teamId || '-'));
  if (!(await teamRef.get()).exists) throw new HttpError(404, 'Team not found.');
  const inTeam = await lobbyRef.collection('members').where('teamId', '==', teamRef.id).get();
  if (!canManage && !inTeam.empty) throw new HttpError(403, 'Only the host or an admin can delete a team with players in it.');
  const batch = db.batch();
  inTeam.docs.forEach((d) => batch.update(d.ref, { teamId: FieldValue.delete() }));
  batch.delete(teamRef);
  await batch.commit();
  return { ok: true };
});

async function profileHandicap(uid: string): Promise<number> {
  const value = Number((await db.collection('participants').doc(uid).get()).data()?.handicap);
  return Number.isFinite(value) ? value : 0;
}

// Handicap used for team play: an admin's override for this event, else the profile's.
export async function eventHandicaps(lobbyRef: FirebaseFirestore.DocumentReference, memberIds: string[]): Promise<Map<string, number>> {
  const [members, participants] = await Promise.all([
    Promise.all(memberIds.map((id) => lobbyRef.collection('members').doc(id).get())),
    Promise.all(memberIds.map((id) => db.collection('participants').doc(id).get())),
  ]);
  return new Map(memberIds.map((id, i) => {
    const override = members[i].data()?.handicapOverride;
    const profile = Number(participants[i].data()?.handicap);
    return [id, typeof override === 'number' ? override : Number.isFinite(profile) ? profile : 0];
  }));
}

export const teamBalance = wrap(async (req) => {
  const { lobbyRef, lobby, canManage, format } = await context(req);
  requireScheduled(lobby);
  if (!canManage) throw new HttpError(403, 'Only the host or an admin can balance the teams.');
  const size = Number(req.body.size ?? format.maxSize);
  if (!Number.isInteger(size) || size < format.minSize || size > format.maxSize) {
    throw new HttpError(400, `Team size must be ${format.minSize}-${format.maxSize}.`);
  }
  const membersSnap = await lobbyRef.collection('members').get();
  const ids = membersSnap.docs.map((d) => d.id);
  if (ids.length < format.minSize) throw new HttpError(409, `Need at least ${format.minSize} players to make a team.`);
  const handicaps = await eventHandicaps(lobbyRef, ids);

  // Snake draft from lowest to highest handicap, so every team gets a mix.
  const teamCount = Math.ceil(ids.length / size);
  const order = [...ids].sort((a, b) => handicaps.get(a)! - handicaps.get(b)!);
  const buckets: string[][] = Array.from({ length: teamCount }, () => []);
  order.forEach((id, i) => {
    const round = Math.floor(i / teamCount);
    const slot = i % teamCount;
    buckets[round % 2 === 0 ? slot : teamCount - 1 - slot].push(id);
  });
  if (buckets.some((b) => b.length < format.minSize)) {
    throw new HttpError(409, `${ids.length} players can't be split into teams of ${size === format.minSize ? size : `${format.minSize}-${size}`}. Try another size.`);
  }

  const oldTeams = await lobbyRef.collection('teams').get();
  const batch = db.batch();
  oldTeams.docs.forEach((d) => batch.delete(d.ref));
  buckets.forEach((bucket, i) => {
    const teamRef = lobbyRef.collection('teams').doc();
    batch.set(teamRef, { name: `Team ${String.fromCharCode(65 + i)}`, createdBy: 'balance', createdAt: new Date().toISOString() });
    bucket.forEach((id) => batch.update(lobbyRef.collection('members').doc(id), { teamId: teamRef.id }));
  });
  await batch.commit();
  return { teams: teamCount };
});

// Recomputes the Playing Handicap of every team in a started lobby, after an
// admin changes someone's handicap during the event.
export async function refreshTeamHandicaps(lobbyRef: FirebaseFirestore.DocumentReference, holes: 9 | 18) {
  const [teamsSnap, membersSnap] = await Promise.all([lobbyRef.collection('teams').get(), lobbyRef.collection('members').get()]);
  const batch = db.batch();
  for (const teamDoc of teamsSnap.docs) {
    const playing = membersSnap.docs.filter((m) => m.data().teamId === teamDoc.id && m.data().chargeStatus === 'charged');
    const handicaps = playing.map((m) => m.data().handicapOverride ?? m.data().handicap ?? 0);
    batch.update(teamDoc.ref, { playingHandicap: scramblePlayingHandicap(handicaps, holes) ?? 0 });
  }
  await batch.commit();
}

export const setHandicap = wrap(async (req) => {
  const { lobbyRef, lobby, admin } = await context(req);
  if (!admin) throw new HttpError(403, "Only an admin can change a player's handicap for an event.");
  if (lobby.status !== 'scheduled' && lobby.status !== 'live') throw new HttpError(409, 'The event is over.');
  const { userId, handicap } = req.body;
  const memberRef = lobbyRef.collection('members').doc(String(userId || '-'));
  if (!(await memberRef.get()).exists) throw new HttpError(404, "That player isn't in this lobby.");
  if (handicap !== null && (typeof handicap !== 'number' || !Number.isFinite(handicap) || handicap < -10 || handicap > 54)) {
    throw new HttpError(400, 'Handicap must be a number from -10 to 54.');
  }
  const override = handicap === null ? null : Math.round(handicap * 10) / 10;
  const update: Record<string, unknown> = { handicapOverride: override === null ? FieldValue.delete() : override };
  if (lobby.status === 'live') {
    // The Start snapshot must follow too, or clearing an override would fall
    // back to a snapshot that still holds it.
    update.handicap = override ?? (await profileHandicap(memberRef.id));
  }
  await memberRef.update(update);
  if (lobby.status === 'live') await refreshTeamHandicaps(lobbyRef, lobby.holes);
  return { ok: true };
});
