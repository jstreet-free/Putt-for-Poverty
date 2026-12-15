import { db } from './admin.js';
import { PlanInput, PlanMember } from './notificationPlan.js';
import { isTeamFormat } from './teamScoring.js';

export type LoadedLobby = Omit<PlanInput, 'nowMs' | 'state' | 'cardCheck' | 'members'> & {
  members: (PlanMember & { teamId?: string; alertsOn?: boolean })[];
  lobbyRef: FirebaseFirestore.DocumentReference;
  lobbyDoc: FirebaseFirestore.DocumentData; // the whole lobby document
  teamEvent: boolean;
};

// Everything the reminder logic needs about one lobby, read in one go: its
// members and the cards they keep (team cards in a team event).
export async function loadLobbyCards(lobbyId: string): Promise<LoadedLobby | null> {
  const lobbyRef = db.collection('lobbies').doc(lobbyId);
  const lobbySnap = await lobbyRef.get();
  const lobby = lobbySnap.data();
  if (!lobby) return null;
  const teamEvent = isTeamFormat(lobby.format);

  const [membersSnap, cardsSnap, teamsSnap] = await Promise.all([
    lobbyRef.collection('members').get(),
    lobbyRef.collection(teamEvent ? 'teamCards' : 'scorecards').get(),
    teamEvent ? lobbyRef.collection('teams').get() : Promise.resolve(null),
  ]);

  const members = membersSnap.docs.map((d) => ({
    id: d.id,
    name: d.data().name,
    chargeStatus: d.data().chargeStatus,
    chargedAtMs: d.data().chargedAt?.toMillis?.(),
    pars: d.data().pars,
    teamId: d.data().teamId as string | undefined,
    alertsOn: d.data().alertsOn as boolean | undefined,
  }));
  const teams = teamsSnap?.docs.map((d) => ({
    id: d.id,
    name: d.data().name,
    memberIds: members.filter((m) => m.teamId === d.id).map((m) => m.id),
    pars: d.data().pars,
    playingHandicap: d.data().playingHandicap,
    unable: !!d.data().unable,
  }));
  const cards = cardsSnap.docs.map((d) => ({
    userId: d.id,
    strokes: d.data().strokes || {},
    updatedAtMs: d.data().updatedAt?.toMillis?.() ?? 0,
  }));

  return {
    lobbyRef,
    lobbyDoc: lobby,
    teamEvent,
    startedAtMs: lobby.startedAt?.toMillis?.() ?? Date.now(),
    lobby: { holes: lobby.holes, pars: lobby.pars },
    members,
    ...(teams ? { teams } : {}),
    cards,
  };
}
