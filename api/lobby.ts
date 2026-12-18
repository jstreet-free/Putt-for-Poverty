import createLobby from './_lib/lobbyActions/create-lobby.js';
import joinLobby from './_lib/lobbyActions/join-lobby.js';
import addLobbyMember from './_lib/lobbyActions/add-lobby-member.js';
import startLobby from './_lib/lobbyActions/start-lobby.js';
import finishLobby from './_lib/lobbyActions/finish-lobby.js';
import deleteLobby from './_lib/lobbyActions/delete-lobby.js';
import setCourse from './_lib/lobbyActions/set-course.js';
import { setHandicap, teamAssign, teamBalance, teamCreate, teamDelete, teamRename } from './_lib/lobbyActions/teams.js';
import { nudge, syncAlerts } from './_lib/lobbyActions/reminders.js';
import { lobbiesEnabled } from './_lib/features.js';

// Every lobby action, behind one serverless function: Vercel's free plan
// allows 12 functions per deployment, so each action is a module under
// _lib/lobbyActions/ instead of its own endpoint. POST { action, ...body }.
const ACTIONS: Record<string, (req: any, res: any) => Promise<unknown>> = {
  create: createLobby,
  join: joinLobby,
  'add-member': addLobbyMember,
  start: startLobby,
  finish: finishLobby,
  delete: deleteLobby,
  'set-course': setCourse,
  'team-create': teamCreate,
  'team-assign': teamAssign,
  'team-rename': teamRename,
  'team-delete': teamDelete,
  'team-balance': teamBalance,
  'set-handicap': setHandicap,
  nudge,
  alerts: syncAlerts,
};

export default async function handler(req: any, res: any) {
  // Lobbies are switched off for the Event Week (src/lib/features.ts).
  if (!lobbiesEnabled()) return res.status(404).json({ error: 'Not found' });

  const action = ACTIONS[req.body?.action];
  if (!action) {
    return res.status(400).json({ error: `action must be one of: ${Object.keys(ACTIONS).join(', ')}.` });
  }
  return action(req, res);
}
