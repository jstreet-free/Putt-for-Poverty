import { db } from './admin.js';
import { loadLobbyCards } from './lobbyCards.js';
import {
  buildUnits, ESCALATION_BODY, hostEscalationBody, NotificationState, planNotifications,
  REMINDER_BODY, TEAM_ESCALATION_BODY, TEAM_REMINDER_BODY,
} from './notificationPlan.js';
import { markUnreachable, sendPush } from './push.js';
import { finishLobby } from './lobbyActions/finish-lobby.js';

// Sends whatever is due for one lobby. Safe to call at any time and from
// several places at once: the state update in the transaction is what claims
// a notification, so it goes out once however many runs overlap.
export async function processLobby(lobbyId: string): Promise<void> {
  const loaded = await loadLobbyCards(lobbyId);
  if (!loaded || loaded.lobbyDoc.status !== 'live') return;
  const { lobbyRef, lobbyDoc } = loaded;

  // The Card Check is over: lock the results. Whoever gets here first does
  // it; finishLobby refuses a lobby that's no longer live.
  const cardCheckEndsMs = lobbyDoc.cardCheckEndsAt?.toMillis?.();
  if (cardCheckEndsMs && cardCheckEndsMs <= Date.now()) {
    await finishLobby(lobbyId).catch((err) => console.warn(`Locking ${lobbyId} after its Card Check:`, err.message));
    return;
  }

  // Lives under the lobby so deleting the lobby removes it. No rule matches
  // this path, so firestore.rules leaves it admin-read only.
  const stateRef = lobbyRef.collection('notifications').doc('state');
  const plan = await db.runTransaction(async (tx) => {
    const stateSnap = await tx.get(stateRef);
    const next = planNotifications({
      ...loaded,
      nowMs: Date.now(),
      state: (stateSnap.data() as NotificationState | undefined) ?? null,
      cardCheck: !!cardCheckEndsMs,
    });
    if (next.stateChanged) tx.set(stateRef, next.state);
    return next;
  });

  const units = new Map(buildUnits(loaded).map((u) => [u.id, u]));
  const everyone = loaded.members.map((m) => m.id);
  const teamOf = (unitId: string) => loaded.teams?.find((t) => t.id === unitId)?.memberIds ?? [unitId];
  const url = `/lobbies?lobby=${lobbyId}`;
  const title = lobbyDoc.name;

  const sends = [
    // A score goes to everyone but whoever keeps that card: in a team event,
    // teammates are standing right there.
    ...plan.scores.map(({ unitId, body }) => sendPush(
      everyone.filter((uid) => !teamOf(unitId).includes(uid)),
      { title, body, tag: `score-${unitId}`, url },
    )),
    ...plan.reminders.map((unitId) => {
      const unit = units.get(unitId)!;
      return sendPush(unit.playerIds, { title, body: unit.isTeam ? TEAM_REMINDER_BODY : REMINDER_BODY, tag: `reminder-${lobbyId}`, url });
    }),
    ...plan.escalations.map((unitId) => {
      const unit = units.get(unitId)!;
      return sendPush(unit.playerIds, { title, body: unit.isTeam ? TEAM_ESCALATION_BODY : ESCALATION_BODY, tag: `reminder-${lobbyId}`, url });
    }),
    // The host hears about anyone still quiet at 30 minutes, unless it's them.
    ...plan.escalations
      .filter((unitId) => !units.get(unitId)!.playerIds.includes(lobbyDoc.creatorId))
      .map((unitId) => sendPush([lobbyDoc.creatorId], {
        title, body: hostEscalationBody(units.get(unitId)!.name), tag: `quiet-${unitId}`, url,
      })),
  ];
  const results = await Promise.all(sends);
  await markUnreachable(lobbyRef, [...new Set(results.flatMap((r) => r.unreachable))]
    .filter((uid) => loaded.members.some((m) => m.id === uid && m.alertsOn !== false)));
}
