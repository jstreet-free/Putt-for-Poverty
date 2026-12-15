import { verifyCaller } from '../auth.js';
import { db, isAdminCaller } from '../admin.js';
import { HttpError, jsonAction } from '../http.js';
import { loadLobbyCards } from '../lobbyCards.js';
import { buildUnits, NotificationState, NUDGE_GAP_MS, nudgeBody, unitsBehind } from '../notificationPlan.js';
import { hasDevice, markUnreachable, sendPush } from '../push.js';

// Score reminders a person asks for (the automatic ones are in
// api/_lib/lobbyNotifications.ts).
//
//   nudge   { lobbyId, unitId }        the host or an admin reminds one player, or one team
//           { lobbyId, behind: true }  ...or everyone behind (quiet 15 min, or over a hole behind)
//   alerts  { lobbyId }                a member: records whether pushes can reach them, for the host's bells

export const nudge = jsonAction(async (req) => {
  const caller = await verifyCaller(req);
  if (!caller) throw new HttpError(401, 'Unauthorized');
  const { lobbyId, unitId, behind } = req.body || {};
  if (typeof lobbyId !== 'string' || !lobbyId) throw new HttpError(400, 'lobbyId is required.');

  const loaded = await loadLobbyCards(lobbyId);
  if (!loaded) throw new HttpError(404, 'Lobby not found.');
  const { lobbyRef, lobbyDoc } = loaded;
  if (lobbyDoc.creatorId !== caller.uid && !(await isAdminCaller(caller))) {
    throw new HttpError(403, 'Only the host or an admin can send reminders.');
  }
  if (lobbyDoc.status !== 'live') throw new HttpError(409, 'Reminders can only be sent during the event.');

  const holes = loaded.lobby.holes;
  // Never the caller's own card: the host reminding themselves makes no sense.
  const units = buildUnits(loaded).filter((u) => !u.playerIds.includes(caller.uid));
  const stateRef = lobbyRef.collection('notifications').doc('state');
  const now = Date.now();

  const { send, skipped } = await db.runTransaction(async (tx) => {
    const state = ((await tx.get(stateRef)).data() as NotificationState | undefined) ?? null;
    let targets;
    if (behind === true) {
      targets = unitsBehind(units, holes, now, state);
    } else {
      const unit = units.find((u) => u.id === unitId);
      if (!unit) throw new HttpError(404, "That player or team isn't scoring in this event.");
      if (unit.holesPlayed >= holes) throw new HttpError(409, `${unit.name} has entered every hole.`);
      targets = [unit];
    }
    const recent = (id: string) => now - (state?.players?.[id]?.nudgedAtMs ?? 0) < NUDGE_GAP_MS;
    const send = targets.filter((u) => !recent(u.id));
    if (send.length) {
      // merge: only nudgedAtMs changes; the rest of each player's state stays.
      tx.set(stateRef, { players: Object.fromEntries(send.map((u) => [u.id, { nudgedAtMs: now }])) }, { merge: true });
    }
    return { send, skipped: targets.filter((u) => recent(u.id)) };
  });

  const from = loaded.members.find((m) => m.id === caller.uid)?.name || 'The organiser';
  const url = `/lobbies?lobby=${lobbyId}`;
  const results = await Promise.all(send.map((unit) => sendPush(unit.playerIds, {
    title: lobbyDoc.name, body: nudgeBody(from, unit), tag: `reminder-${lobbyId}`, url,
  })));
  const unreachable = [...new Set(results.flatMap((r) => r.unreachable))];
  await markUnreachable(lobbyRef, unreachable);

  return {
    reminded: send.map((u) => u.name),
    // Pressed again within NUDGE_GAP_MS: not sent, so phones don't buzz twice.
    skipped: skipped.map((u) => u.name),
    // Whoever has no working alerts: the host has to tell them in person.
    noAlerts: unreachable.map((uid) => loaded.members.find((m) => m.id === uid)?.name ?? 'A player'),
  };
});

export const syncAlerts = jsonAction(async (req) => {
  const caller = await verifyCaller(req);
  if (!caller) throw new HttpError(401, 'Unauthorized');
  const { lobbyId } = req.body || {};
  if (typeof lobbyId !== 'string' || !lobbyId) throw new HttpError(400, 'lobbyId is required.');
  const memberRef = db.collection('lobbies').doc(lobbyId).collection('members').doc(caller.uid);
  const member = await memberRef.get();
  if (!member.exists) throw new HttpError(404, "You aren't in this lobby.");
  const alertsOn = await hasDevice(caller.uid);
  if (member.data()!.alertsOn !== alertsOn) await memberRef.update({ alertsOn });
  return { alertsOn };
});
