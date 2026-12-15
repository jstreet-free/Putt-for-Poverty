import { getMessaging } from 'firebase-admin/messaging';
import { db } from './admin.js';

// A notification about a round is stale once the moment has passed.
const PUSH_TTL_SECONDS = 600;

// FCM's answer for a device that uninstalled or revoked permission.
const DEAD_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

export interface Push {
  title: string;
  body: string;
  tag: string;
  url: string;
}

// Whether a player has any device registered for pushes.
export async function hasDevice(uid: string): Promise<boolean> {
  return !(await db.collection('pushTokens').where('uid', '==', uid).limit(1).get()).empty;
}

// Data-only on purpose: public/sw.js is the one place that shows a
// notification, so a message can't be displayed twice.
// Returns the players it couldn't reach on any device, so callers can show
// the host that their alerts are off.
export async function sendPush(userIds: string[], push: Push): Promise<{ unreachable: string[] }> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return { unreachable: [] };

  const snaps = await Promise.all(ids.map((uid) => db.collection('pushTokens').where('uid', '==', uid).get()));
  const tokenDocs = snaps.flatMap((snap) => snap.docs);
  const reached = new Set<string>();
  if (tokenDocs.length) {
    let responses;
    try {
      ({ responses } = await getMessaging().sendEach(tokenDocs.map((tokenDoc) => ({
        token: tokenDoc.id,
        data: { ...push },
        webpush: { headers: { Urgency: 'high', TTL: String(PUSH_TTL_SECONDS) } },
      }))));
    } catch (err: any) {
      // FCM itself failed (credentials, outage). Whatever asked for the push
      // (a Finish, a reminder run) still stands; nobody is marked unreachable.
      console.error('Push sending failed:', err?.message ?? err);
      return { unreachable: [] };
    }

    await Promise.all(responses.map(async (response, i) => {
      const uid = tokenDocs[i].data().uid;
      if (!response.error) { reached.add(uid); return; }
      if (DEAD_TOKEN_CODES.has(response.error.code)) {
        await tokenDocs[i].ref.delete();
      } else {
        // Not known to be dead (a network blip): don't call them unreachable.
        reached.add(uid);
        console.warn(`Push failed (${response.error.code}): ${response.error.message}`);
      }
    }));
  }
  return { unreachable: ids.filter((uid) => !reached.has(uid)) };
}

// Keeps members.alertsOn (the host's bells) in step with what sending found.
export async function markUnreachable(lobbyRef: FirebaseFirestore.DocumentReference, uids: string[]): Promise<void> {
  if (!uids.length) return;
  // update, not set: someone who has left the lobby mustn't be re-created.
  await Promise.all(uids.map((uid) => lobbyRef.collection('members').doc(uid).update({ alertsOn: false }).catch(() => {})));
}
