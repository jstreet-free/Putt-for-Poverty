import { verifyCaller } from '../auth.js';
import { db, Timestamp } from '../admin.js';
import { isAdminCaller } from '../admin.js';
import { HttpError, sendError } from '../http.js';
import { getPars, getPlayerPars, hasOwnPars, rankScorecards, sumPars, tallyStrokes, Tally } from '../scoring.js';
import { isTeamFormat, rankTeams, TeamStandingRow, TeamTally } from '../teamScoring.js';
import { loadLobbyCards } from '../lobbyCards.js';
import { buildUnits, CARD_CHECK_MS, cardCheckBody } from '../notificationPlan.js';
import { markUnreachable, sendPush } from '../push.js';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

// Exported so api/lobby-maintenance.ts can call this directly for lobbies
// whose event has run past its window without the host pressing Finish.
export async function finishLobby(lobbyId: string): Promise<{ standingsCount: number }> {
  const lobbyRef = db.collection('lobbies').doc(lobbyId);

  const outcome = await db.runTransaction(async (tx) => {
    const lobbySnap = await tx.get(lobbyRef);
    if (!lobbySnap.exists) throw new HttpError(404, 'Lobby not found.');
    const lobby = lobbySnap.data()!;
    if (lobby.status !== 'live') throw new HttpError(409, 'Lobby is not live.');

    const membersSnap = await tx.get(lobbyRef.collection('members'));
    const scorecardsSnap = await tx.get(lobbyRef.collection('scorecards'));
    const teamEvent = isTeamFormat(lobby.format);
    const teamsSnap = teamEvent ? await tx.get(lobbyRef.collection('teams')) : null;
    const teamCardsSnap = teamEvent ? await tx.get(lobbyRef.collection('teamCards')) : null;
    const scorecardByUid = new Map(scorecardsSnap.docs.map((d) => [d.id, d.data()]));

    const chargedMembers = membersSnap.docs.filter((d) => d.data().chargeStatus === 'charged');
    const typedLobby = lobby as { holes: 9 | 18; pars?: number[] };
    const pars = getPars(typedLobby);

    // Never trust client-computed totals — recompute from raw per-hole
    // strokes, using each player's par as it stands at finish (their own if
    // they set one for the club they played, otherwise the lobby's).
    const tallies: Tally[] = chargedMembers.map((memberDoc) => {
      const member = memberDoc.data();
      const card = scorecardByUid.get(memberDoc.id);
      const strokes = card?.strokes && typeof card.strokes === 'object' ? card.strokes : {};
      const playerPars = getPlayerPars(typedLobby, member);
      const ownPar = hasOwnPars(typedLobby, member);
      return {
        userId: memberDoc.id,
        name: member.name,
        ...(member.avatarUrl ? { avatarUrl: member.avatarUrl } : {}),
        ...(ownPar ? { coursePar: sumPars(playerPars) } : {}),
        ...(ownPar && (member.course ?? member.club)?.name ? { clubName: (member.course ?? member.club).name } : {}),
        ...tallyStrokes(strokes, playerPars, lobby.holes),
      };
    });

    const standings = teamEvent ? [] : rankScorecards(tallies, lobby.holes, 'final');
    const now = Timestamp.now();

    // Team events: one card per team, ranked on net (how they're won), with
    // gross alongside. Recomputed from the raw strokes, like players' cards.
    let teamStandings: TeamStandingRow[] = [];
    let teamStandingsGross: TeamStandingRow[] = [];
    if (teamsSnap && teamCardsSnap) {
      const cardByTeam = new Map(teamCardsSnap.docs.map((d) => [d.id, d.data()]));
      const teamTallies: TeamTally[] = teamsSnap.docs.map((teamDoc) => {
        const team = teamDoc.data();
        const card = cardByTeam.get(teamDoc.id);
        return {
          teamId: teamDoc.id,
          name: team.name,
          memberNames: chargedMembers.filter((m) => m.data().teamId === teamDoc.id).map((m) => m.data().name),
          strokes: card?.strokes && typeof card.strokes === 'object' ? card.strokes : {},
          pars: Array.isArray(team.pars) && team.pars.length === lobby.holes ? team.pars : pars,
          playingHandicap: Number(team.playingHandicap) || 0,
          unable: !!team.unable,
          ...(team.course?.name ? { courseName: team.course.name } : {}),
        };
      });
      teamStandings = rankTeams(teamTallies, lobby.holes, 'final', 'net');
      teamStandingsGross = rankTeams(teamTallies, lobby.holes, 'final', 'gross');
    }

    const result = {
      lobbyId,
      lobbyName: lobby.name,
      eventDate: lobby.eventDate,
      startedAt: lobby.startedAt || null,
      finishedAt: now,
      holes: lobby.holes,
      pars,
      standings,
      format: lobby.format || 'individual',
      ...(teamEvent ? { teamStandings, teamStandingsGross } : {}),
    };

    tx.set(lobbyRef.collection('results').doc('final'), result);

    for (const memberDoc of membersSnap.docs) {
      const uid = memberDoc.id;
      const standing = standings.find((s) => s.userId === uid) || null;
      const isSpectator = memberDoc.data().chargeStatus !== 'charged';
      const myTeam = teamEvent ? teamStandings.find((t) => t.teamId === memberDoc.data().teamId) || null : null;
      const historyEntry = teamEvent
        ? {
            ...result,
            // A team's result is each member's result; to par is net.
            myStatus: isSpectator || !myTeam ? 'spectator' : myTeam.status === 'unable' ? 'dnf' : myTeam.status,
            myPosition: myTeam ? myTeam.position : null,
            myTotal: myTeam ? myTeam.total : null,
            myToPar: myTeam ? myTeam.netToPar : null,
            myTeam: myTeam ? { teamId: myTeam.teamId, name: myTeam.name, grossToPar: myTeam.toPar, playingHandicap: myTeam.playingHandicap } : null,
            playerCount: teamStandings.length,
          }
        : {
            ...result,
            myStatus: isSpectator || !standing ? 'spectator' : standing.status,
            myPosition: standing ? standing.position : null,
            myTotal: standing ? standing.total : null,
            myToPar: standing ? standing.toPar : null,
            playerCount: standings.length,
          };
      tx.set(db.collection('users').doc(uid).collection('history').doc(lobbyId), historyEntry);
    }

    tx.update(lobbyRef, {
      status: 'finished',
      finishedAt: now,
      expiresAt: Timestamp.fromMillis(now.toMillis() + SEVEN_DAYS_MS),
      updatedAt: now,
    });

    return { standingsCount: teamEvent ? teamStandings.length : standings.length };
  });

  // Firestore transactions can't recursively delete a subcollection, so this
  // runs just after — the lobby is already 'finished' by this point, so a
  // location write racing in gets rejected by the rules regardless.
  await db.recursiveDelete(lobbyRef.collection('locations'));

  return outcome;
}

// The host's Finish: if any card has missing holes, start the Card Check
// (CONTEXT.md) instead of locking the results: tell those players which
// holes, and lock when it ends. Returns null when every card is complete,
// so the caller can lock straight away.
export async function openCardCheck(lobbyId: string): Promise<{ cardCheckEndsAt: string; missing: { name: string; holes: number[] }[] } | null> {
  const loaded = await loadLobbyCards(lobbyId);
  if (!loaded) throw new HttpError(404, 'Lobby not found.');
  const gaps = buildUnits(loaded).filter((u) => u.missing.length > 0);
  if (gaps.length === 0) return null;

  const expiresMs = loaded.lobbyDoc.expiresAt?.toMillis?.() ?? Infinity;
  const endsAt = Timestamp.fromMillis(Math.min(Date.now() + CARD_CHECK_MS, expiresMs));
  const opened = await db.runTransaction(async (tx) => {
    const snap = await tx.get(loaded.lobbyRef);
    const lobby = snap.data();
    if (!lobby || lobby.status !== 'live') throw new HttpError(409, 'Lobby is not live.');
    if (lobby.cardCheckEndsAt) return false; // someone else just opened it
    tx.update(loaded.lobbyRef, { cardCheckEndsAt: endsAt });
    return true;
  });

  if (opened) {
    const url = `/lobbies?lobby=${lobbyId}`;
    const results = await Promise.all(gaps.map((unit) => sendPush(unit.playerIds, {
      title: loaded.lobbyDoc.name, body: cardCheckBody(unit.missing, unit.isTeam), tag: `card-check-${lobbyId}`, url,
    })));
    await markUnreachable(loaded.lobbyRef, results.flatMap((r) => r.unreachable));
  }
  return {
    cardCheckEndsAt: endsAt.toDate().toISOString(),
    missing: gaps.map((u) => ({ name: u.name, holes: u.missing })),
  };
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const caller = await verifyCaller(req);
    if (!caller) throw new HttpError(401, 'Unauthorized');

    // lock: the host (or an admin) skipping or ending the Card Check.
    const { lobbyId, lock } = req.body || {};
    if (typeof lobbyId !== 'string' || !lobbyId) {
      throw new HttpError(400, 'lobbyId is required.');
    }

    const lobbyRef = db.collection('lobbies').doc(lobbyId);
    const lobbySnap = await lobbyRef.get();
    if (!lobbySnap.exists) throw new HttpError(404, 'Lobby not found.');
    const lobby = lobbySnap.data()!;

    const admin = await isAdminCaller(caller);
    const isCreator = lobby.creatorId === caller.uid;
    const memberSnap = await lobbyRef.collection('members').doc(caller.uid).get();
    const isMember = memberSnap.exists;
    const isPastExpiry = lobby.expiresAt && lobby.expiresAt.toMillis() <= Date.now();

    const cardCheckEndsMs = lobby.cardCheckEndsAt?.toMillis?.();
    const cardCheckOver = !!cardCheckEndsMs && cardCheckEndsMs <= Date.now();

    // The host or an admin can always finish. Otherwise, any member can
    // trigger it once the event's window or its Card Check has run out:
    // the client-side fallback for when no scheduler gets there first.
    if (!admin && !isCreator && !(isMember && (isPastExpiry || cardCheckOver))) {
      throw new HttpError(403, 'Only the host can finish this event.');
    }

    if (lobby.status === 'live' && !cardCheckEndsMs && !lock && !isPastExpiry) {
      const cardCheck = await openCardCheck(lobbyId);
      if (cardCheck) return res.status(200).json({ cardCheck });
    }

    const result = await finishLobby(lobbyId);
    res.status(200).json(result);
  } catch (err) {
    sendError(res, err);
  }
}
