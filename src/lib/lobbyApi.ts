import { auth } from './firebase';

// Thin client for the server-side lobby endpoints. Every lobby action that
// touches credits, membership, or lifecycle status goes through one of these
// — never a direct client write — so the server (via firebase-admin) is the
// only thing that can ever change usedRounds/paidRounds or a lobby's status.
async function post<T>(path: string, body: unknown): Promise<T> {
  const idToken = await auth.currentUser?.getIdToken();
  const res = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify(body),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

// Every lobby action goes to the one /api/lobby function (see api/lobby.ts).
function lobbyAction<T>(action: string, body: Record<string, unknown>): Promise<T> {
  return post<T>('/api/lobby', { action, ...body });
}

export function apiCreateLobby(input: { name: string; isClosed: boolean; eventDate: string; holes: 9 | 18; courseId?: string | null; format?: string }) {
  return lobbyAction<{ id: string; shareCode: string | null }>('create', input);
}

// See api/_lib/lobbyActions/set-course.ts for what each target means and who may use it.
export function apiSetCourse(input: {
  lobbyId: string;
  target: 'event' | 'player' | 'team' | 'everyone';
  courseId: string | null;
  userId?: string;
  teamId?: string;
}) {
  return lobbyAction<{ ok: true }>('set-course', input);
}

export function apiJoinLobby(input: { lobbyId: string; code?: string }) {
  return lobbyAction<{ ok: true; alreadyMember?: boolean; charged?: boolean }>('join', input);
}

export function apiAddLobbyMember(input: { lobbyId: string; userId: string }) {
  return lobbyAction<{ ok: true; alreadyMember: boolean; charged: boolean }>('add-member', input);
}

export function apiStartLobby(lobbyId: string) {
  return lobbyAction<{ charged: number; skipped: number }>('start', { lobbyId });
}

export type FinishResult =
  | { standingsCount: number }
  | { cardCheck: { cardCheckEndsAt: string; missing: { name: string; holes: number[] }[] } };

// lock: end (or skip) the Card Check and make the results final now.
export function apiFinishLobby(lobbyId: string, lock = false) {
  return lobbyAction<FinishResult>('finish', { lobbyId, lock });
}

export interface NudgeResult { reminded: string[]; skipped: string[]; noAlerts: string[] }

// The host's Remind: one player (or team, by id), or everyone behind.
export function apiNudge(lobbyId: string, target: { unitId: string } | { behind: true }) {
  return lobbyAction<NudgeResult>('nudge', { lobbyId, ...target });
}

// Tells the lobby whether pushes can reach this player, for the host's bells.
export function apiSyncAlerts(lobbyId: string) {
  return lobbyAction<{ alertsOn: boolean }>('alerts', { lobbyId });
}

export function apiNotifyLobby(lobbyId: string) {
  return post<{ ok: true }>('/api/lobby-notifications', { lobbyId });
}

export function apiDeleteLobby(lobbyId: string) {
  return lobbyAction<{ ok: true }>('delete', { lobbyId });
}

// Team events: see api/_lib/lobbyActions/teams.ts for who may do what.
export function apiTeamCreate(lobbyId: string, name: string) {
  return lobbyAction<{ id: string }>('team-create', { lobbyId, name });
}

export function apiTeamAssign(lobbyId: string, teamId: string | null, userId?: string) {
  return lobbyAction<{ ok: true }>('team-assign', { lobbyId, teamId, userId });
}

export function apiTeamRename(lobbyId: string, teamId: string, name: string) {
  return lobbyAction<{ ok: true }>('team-rename', { lobbyId, teamId, name });
}

export function apiTeamDelete(lobbyId: string, teamId: string) {
  return lobbyAction<{ ok: true }>('team-delete', { lobbyId, teamId });
}

export function apiTeamBalance(lobbyId: string, size: number) {
  return lobbyAction<{ teams: number }>('team-balance', { lobbyId, size });
}

export function apiSetHandicap(lobbyId: string, userId: string, handicap: number | null) {
  return lobbyAction<{ ok: true }>('set-handicap', { lobbyId, userId, handicap });
}
