import { formatToPar, getPlayerPars, tallyStrokes } from './scoring.js';

// Decides which lobby notifications are due. Pure (no Firebase) so it can be
// tested directly; api/_lib/lobbyNotifications.ts does the reads and sends.
//
// Everything works on "units": who keeps a card. In an Individual lobby a
// unit is a charged player; in a team event it's a team (one shared card),
// and a team's reminders go to every player on it.

// A hole takes about 13 minutes (18 in 4 hours), so a player entering scores
// as they go never reaches this; only one who has forgotten does.
export const QUIET_MS = 15 * 60 * 1000;

// Still nothing after this long: a second, firmer reminder, and the host is told.
export const ESCALATE_MS = 30 * 60 * 1000;

// A player correcting a hole shouldn't buzz everyone twice. A change inside
// this gap stays pending and goes out on a later run, as the latest score.
export const SCORE_PUSH_GAP_MS = 30 * 1000;

// The host's Remind button can't buzz the same player again sooner than this.
export const NUDGE_GAP_MS = 2 * 60 * 1000;

// After the host presses Finish: time to fill in forgotten holes (CONTEXT.md: Card Check).
export const CARD_CHECK_MS = 30 * 60 * 1000;

export const REMINDER_BODY = "You haven't entered a score in a while. If you've finished a hole, add it now.";
export const TEAM_REMINDER_BODY = "Your team hasn't entered a score in a while. If you've finished a hole, add it now.";
export const ESCALATION_BODY = 'Still no score for 30 minutes. Add your holes now so your round counts.';
export const TEAM_ESCALATION_BODY = "Still no team score for 30 minutes. Add your team's holes now so your round counts.";

export function hostEscalationBody(name: string): string {
  return `${name} hasn't entered a score for 30 minutes.`;
}

export interface PlayerState {
  // What was last announced, and when.
  strokes: string;
  sentAtMs: number;
  // When their score last really changed.
  lastChangeMs: number;
  // The lastChangeMs a reminder already went out for: one per quiet spell.
  remindedForMs: number | null;
  // Same, for the 30-minute reminder.
  escalatedForMs?: number | null;
  // When the host last pressed Remind for them.
  nudgedAtMs?: number;
}

export interface NotificationState {
  // Keyed by unit: a player's uid, or a team's id in a team event.
  players: Record<string, PlayerState>;
}

export interface PlanMember {
  id: string;
  name: string;
  chargeStatus?: string;
  chargedAtMs?: number;
  pars?: number[];
}

export interface PlanTeam {
  id: string;
  name: string;
  memberIds: string[];
  pars?: number[];
  playingHandicap?: number;
  unable?: boolean;
}

export interface PlanCard {
  // A player's uid, or a team's id for a team card.
  userId: string;
  strokes: Record<string, number>;
  updatedAtMs: number;
}

export interface PlanInput {
  nowMs: number;
  startedAtMs: number;
  lobby: { holes: 9 | 18; pars?: number[] };
  members: PlanMember[];
  // Set for a team event: the units are these teams, and `cards` are team cards.
  teams?: PlanTeam[];
  cards: PlanCard[];
  state: NotificationState | null;
  // During the Card Check nobody is chased for being quiet: they've been told
  // which holes are missing, and the results lock on their own.
  cardCheck?: boolean;
}

export interface Unit {
  id: string;
  name: string;
  isTeam: boolean;
  // The players who keep this card (and are reminded about it).
  playerIds: string[];
  holesPlayed: number;
  toPar: number;      // net for a team, pro rata while live
  missing: number[];  // holes with no score yet
  // When the quiet clock started if the card has never changed.
  startMs: number;
  strokes: Record<string, number>;
  cardUpdatedAtMs: number | null;
}

export interface Plan {
  scores: { unitId: string; body: string }[];
  // Units to remind about their own card, after QUIET_MS.
  reminders: string[];
  // Units still quiet after ESCALATE_MS: reminded again, and the host told.
  escalations: string[];
  state: NotificationState;
  stateChanged: boolean;
}

export function missingHoles(strokes: Record<string, number>, holes: number): number[] {
  const out: number[] = [];
  for (let hole = 1; hole <= holes; hole++) {
    const value = strokes?.[String(hole)];
    if (!Number.isInteger(value) || value < 1 || value > 15) out.push(hole);
  }
  return out;
}

// "4", "4 and 11", "4, 11 and 12", or "9 holes" when the list is long.
export function holeList(holes: number[]): string {
  if (holes.length > 5) return `${holes.length} holes`;
  const prefix = holes.length === 1 ? 'hole' : 'holes';
  if (holes.length <= 1) return `${prefix} ${holes.join('')}`;
  return `${prefix} ${holes.slice(0, -1).join(', ')} and ${holes[holes.length - 1]}`;
}

export function cardCheckBody(missing: number[], isTeam: boolean): string {
  return `${isTeam ? "Your team's card" : 'Your card'} is missing ${holeList(missing)}. Add ${missing.length === 1 ? 'it' : 'them'} in the next 30 minutes, before the results are final.`;
}

export function nudgeBody(from: string, unit: Pick<Unit, 'isTeam' | 'name' | 'missing'>): string {
  const next = unit.missing[0];
  const whose = unit.isTeam ? `${unit.name}'s score` : 'your score';
  return next ? `${from} is waiting for ${whose}. Next up: hole ${next}.` : `${from} is waiting for ${whose}.`;
}

// The cards that are kept in this lobby, with what's on them.
export function buildUnits(input: Pick<PlanInput, 'startedAtMs' | 'lobby' | 'members' | 'teams' | 'cards'>): Unit[] {
  const { startedAtMs, lobby, members, teams, cards } = input;
  const charged = members.filter((m) => m.chargeStatus === 'charged');
  const cardFor = (id: string) => cards.find((c) => c.userId === id);

  if (teams) {
    return teams
      .map((team) => ({ team, players: charged.filter((m) => team.memberIds.includes(m.id)) }))
      .filter(({ team, players }) => !team.unable && players.length > 0)
      .map(({ team, players }) => {
        const card = cardFor(team.id);
        const strokes = card?.strokes ?? {};
        const { total, parPlayed, holesPlayed } = tallyStrokes(strokes, getPlayerPars(lobby, { pars: team.pars }), lobby.holes);
        const handicapSoFar = Math.round(((team.playingHandicap ?? 0) * holesPlayed) / lobby.holes);
        return {
          id: team.id,
          name: team.name,
          isTeam: true,
          playerIds: players.map((p) => p.id),
          holesPlayed,
          toPar: total - parPlayed - handicapSoFar,
          missing: missingHoles(strokes, lobby.holes),
          startMs: Math.max(startedAtMs, ...players.map((p) => p.chargedAtMs ?? 0)),
          strokes,
          cardUpdatedAtMs: card ? card.updatedAtMs : null,
        };
      });
  }

  return charged.map((member) => {
    const card = cardFor(member.id);
    const strokes = card?.strokes ?? {};
    const { total, parPlayed, holesPlayed } = tallyStrokes(strokes, getPlayerPars(lobby, member), lobby.holes);
    return {
      id: member.id,
      name: member.name,
      isTeam: false,
      playerIds: [member.id],
      holesPlayed,
      toPar: total - parPlayed,
      missing: missingHoles(strokes, lobby.holes),
      // A late joiner's clock starts when they join, not when the event did.
      startMs: Math.max(startedAtMs, member.chargedAtMs ?? 0),
      strokes,
      cardUpdatedAtMs: card ? card.updatedAtMs : null,
    };
  });
}

// When a unit last entered a score, as best we know.
export function lastChangeMs(unit: Unit, state: NotificationState | null): number {
  return state?.players?.[unit.id]?.lastChangeMs ?? Math.max(unit.startMs, unit.cardUpdatedAtMs ?? 0);
}

// "Everyone behind", for the host's Remind button: not finished, and either
// quiet for QUIET_MS or more than a hole behind whoever has entered the most.
export function unitsBehind(units: Unit[], holes: number, nowMs: number, state: NotificationState | null): Unit[] {
  const most = Math.max(0, ...units.map((u) => u.holesPlayed));
  return units.filter((u) => u.holesPlayed < holes
    && (nowMs - lastChangeMs(u, state) >= QUIET_MS || u.holesPlayed < most - 1));
}

// Scorecard used to re-save the card whenever it opened, so updatedAt moving
// doesn't mean a score changed. Only a different set of strokes counts.
function strokesKey(strokes: Record<string, number>): string {
  return Object.keys(strokes).sort().map((hole) => `${hole}:${strokes[hole]}`).join(',');
}

function scoreBody(unit: Unit, holes: number): string {
  const score = `${formatToPar(unit.toPar)}${unit.isTeam ? ' net' : ''}`;
  return unit.holesPlayed >= holes
    ? `${unit.name} finished at ${score}`
    : `${unit.name} is ${score} thru ${unit.holesPlayed}`;
}

export function planNotifications(input: PlanInput): Plan {
  const { nowMs, lobby, cards, state, cardCheck } = input;
  const players = { ...state?.players };
  const scores: Plan['scores'] = [];
  const reminders: string[] = [];
  const escalations: string[] = [];
  let stateChanged = false;

  // Spectators and teams too small to play can't score, so there's nothing
  // to announce or remind them of.
  for (const unit of buildUnits(input)) {
    const card = cards.find((c) => c.userId === unit.id);
    // Defaults first: the host's Remind can save an entry holding only nudgedAtMs.
    const player: PlayerState = {
      strokes: '',
      sentAtMs: 0,
      lastChangeMs: unit.startMs,
      remindedForMs: null,
      ...players[unit.id],
    };
    let playerChanged = false;

    const strokes = strokesKey(unit.strokes);
    if (card && strokes !== player.strokes) {
      playerChanged = true;
      player.lastChangeMs = Math.max(player.lastChangeMs, card.updatedAtMs);
      if (nowMs - player.sentAtMs >= SCORE_PUSH_GAP_MS) {
        player.strokes = strokes;
        player.sentAtMs = nowMs;
        scores.push({ unitId: unit.id, body: scoreBody(unit, lobby.holes) });
      }
    }

    const quietFor = nowMs - player.lastChangeMs;
    if (!cardCheck && unit.holesPlayed < lobby.holes) {
      if (quietFor >= ESCALATE_MS && (player.escalatedForMs ?? null) !== player.lastChangeMs) {
        // If both are due at once (say the scheduler was down), one push is enough.
        playerChanged = true;
        player.escalatedForMs = player.lastChangeMs;
        player.remindedForMs = player.lastChangeMs;
        escalations.push(unit.id);
      } else if (quietFor >= QUIET_MS && player.remindedForMs !== player.lastChangeMs) {
        playerChanged = true;
        player.remindedForMs = player.lastChangeMs;
        reminders.push(unit.id);
      }
    }

    if (playerChanged) {
      players[unit.id] = player;
      stateChanged = true;
    }
  }

  return { scores, reminders, escalations, state: { players }, stateChanged };
}
