import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { Lobby, LobbyMember, LobbyResult, Team, TeamCard } from '../../types';
import {
  announceScoreSaved, assignTeam, balanceTeams, createTeam, deleteTeam, renameTeam, saveTeamHoles, setEventHandicap,
  setTeamCourse, subscribeToTeamCards, subscribeToTeams,
} from '../../lib/lobbyService';
import { DEFAULT_PAR, formatToPar } from '../../lib/lobbyScoring';
import { isTeamFormat, rankTeams, scramblePlayingHandicap, TEAM_FORMATS, TeamStandingRow } from '../../lib/teamScoring';
import { CourseLabel, CoursePicker, useAction } from './CoursePanels';
import { firstMissingHole, QUIET_MS, toMillis } from '../../lib/reminders';
import { AlertBell, LastScore, RemindBehindButton, RemindButton } from './Reminders';
import {
  AlertTriangle, Eye, Loader2, LogOut, Minus, Pencil, Plus, Shuffle, Trash2, Trophy, UserPlus, Users,
} from 'lucide-react';

// Team events (CONTEXT.md: Team, Team Course, Texas Scramble, Playing
// Handicap, Countback). Every change to a team goes through the server;
// the only client write is the team's own card while live.
//   TeamsPanel        before Start: choose, build and balance teams
//   TeamCoursePanel   a team's Team Course
//   TeamScorecard     the one card a team shares
//   TeamLeaderboard   live team standings, net and gross
//   TeamStandingsList final team standings

export function formatLabel(lobby: Pick<Lobby, 'format'>): string | null {
  return isTeamFormat(lobby.format) ? TEAM_FORMATS[lobby.format].label : null;
}

// lobbyId null: not a team event, nothing to load.
export function useTeams(lobbyId: string | null, withCards: boolean) {
  const [teams, setTeams] = useState<Team[]>([]);
  const [cards, setCards] = useState<TeamCard[]>([]);
  useEffect(() => {
    if (!lobbyId) { setTeams([]); return; }
    const unsub = subscribeToTeams(lobbyId, setTeams, (err) => console.warn('Could not load teams:', err));
    return () => unsub();
  }, [lobbyId]);
  useEffect(() => {
    if (!withCards || !lobbyId) return;
    const unsub = subscribeToTeamCards(lobbyId, setCards, (err) => console.warn('Could not load team cards:', err));
    return () => unsub();
  }, [lobbyId, withCards]);
  const sorted = useMemo(() => [...teams].sort((a, b) => a.name.localeCompare(b.name)), [teams]);
  return { teams: sorted, cards };
}

export function teamPars(lobby: Lobby, team: Team | undefined): number[] {
  if (team?.pars && team.pars.length === lobby.holes) return team.pars;
  if (lobby.pars && lobby.pars.length === lobby.holes) return lobby.pars;
  return Array.from({ length: lobby.holes }, () => DEFAULT_PAR);
}

// Why Start is blocked in a team event, if it is: everyone needs a team.
export function teamStartProblem(lobby: Lobby, members: LobbyMember[], teams: Team[]): string | null {
  if (!isTeamFormat(lobby.format)) return null;
  const teamIds = new Set(teams.map((t) => t.id));
  const loose = members.filter((m) => !m.teamId || !teamIds.has(m.teamId));
  if (loose.length === 0) return null;
  return `Everyone needs a team before you start. Not in a team yet: ${loose.map((m) => m.name).join(', ')}.`;
}

// Profile handicaps, which team play uses as course handicaps (CONTEXT.md).
function useProfileHandicaps(ids: string[]) {
  const [byId, setById] = useState<Map<string, number>>(new Map());
  const key = [...ids].sort().join(',');
  useEffect(() => {
    let active = true;
    Promise.all(ids.map((id) => getDoc(doc(db, 'participants', id)).then((s) => [id, Number(s.data()?.handicap)] as const).catch(() => [id, NaN] as const)))
      .then((pairs) => { if (active) setById(new Map(pairs.map(([id, h]) => [id, Number.isFinite(h) ? h : 0]))); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return byId;
}

function eventHandicap(member: LobbyMember, profile: Map<string, number>): number {
  if (typeof member.handicapOverride === 'number') return member.handicapOverride;
  if (typeof member.handicap === 'number') return member.handicap;
  return profile.get(member.id) ?? 0;
}

function Status({ busy, error }: { busy: boolean; error: string | null }) {
  return (
    <>
      {busy && <p className="text-xs font-bold text-slate-400 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Saving...</p>}
      {error && <p className="text-xs font-bold text-rose-600">{error}</p>}
    </>
  );
}

// An admin's handicap for this event only: changes the team's Playing Handicap.
function HandicapOverride({ lobby, member, profile }: { lobby: Lobby; member: LobbyMember; profile: number }) {
  const [value, setValue] = useState(member.handicapOverride?.toString() ?? '');
  const { busy, error, run } = useAction();
  const save = () => {
    const trimmed = value.trim();
    const parsed = trimmed === '' ? null : Number(trimmed);
    if (parsed !== null && !Number.isFinite(parsed)) return;
    if (parsed === (member.handicapOverride ?? null)) return;
    run(() => setEventHandicap(lobby.id, member.id, parsed).then(() => {}));
  };
  return (
    <span className="inline-flex items-center gap-1">
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        placeholder={String(profile)}
        inputMode="decimal"
        aria-label={`Event handicap for ${member.name}`}
        title="Admin: handicap for this event only. Empty uses the profile."
        className="w-12 bg-white border-2 border-slate-100 rounded-md px-1 py-0.5 text-[10px] font-black text-slate-700 text-center"
      />
      {busy && <Loader2 size={10} className="animate-spin text-slate-400" />}
      {error && <span className="text-[9px] font-bold text-rose-600" title={error}>!</span>}
    </span>
  );
}

export function TeamCoursePanel({ lobby, team, canChange }: { lobby: Lobby; team: Team; canChange: boolean }) {
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAction();
  const own = team.course ?? null;
  const playing = own ?? lobby.course ?? lobby.club ?? null;
  const choose = (courseId: string | null) => run(() => setTeamCourse(lobby.id, team.id, courseId), () => setOpen(false));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[9px] font-black text-slate-400 uppercase tracking-widest">{own ? 'Team course' : "Team course (the event's)"}</div>
          <CourseLabel courseRef={playing} pars={teamPars(lobby, team)} />
          {team.courseChangedByAdmin && <div className="text-[10px] font-bold text-blue-600 uppercase">Changed by an admin</div>}
        </div>
        {canChange && (
          <button type="button" onClick={() => setOpen((v) => !v)}
            className="shrink-0 bg-white border-2 border-slate-100 text-slate-600 px-2.5 py-1 rounded-lg font-black text-[10px] uppercase hover:bg-slate-100">
            {open ? 'Close' : 'Change'}
          </button>
        )}
      </div>
      {open && (
        <div className="space-y-2">
          <CoursePicker holes={lobby.holes} selectedId={playing?.id ?? null} onPick={(c) => choose(c.id)} />
          {own && (
            <button type="button" onClick={() => choose(null)} disabled={busy}
              className="w-full bg-slate-100 text-slate-600 p-2 rounded-xl font-black text-[10px] uppercase hover:bg-slate-200 disabled:opacity-50">
              Play the event's course instead
            </button>
          )}
          <p className="text-[10px] text-slate-400 font-medium">Changes the whole team's card. Possible until the team enters its first score; after that, ask an admin.</p>
        </div>
      )}
      <Status busy={busy} error={error} />
    </div>
  );
}

// Before Start: players pick or make a team; the host or an admin can move
// anyone, or balance the teams by handicap. Teams lock at Start.
export function TeamsPanel({ lobby, members, currentUserId, canManage, isAdmin }: {
  lobby: Lobby;
  members: LobbyMember[];
  currentUserId: string;
  canManage: boolean;
  isAdmin: boolean;
}) {
  const format = isTeamFormat(lobby.format) ? TEAM_FORMATS[lobby.format] : null;
  const { teams } = useTeams(lobby.id, false);
  const profile = useProfileHandicaps(members.map((m) => m.id));
  const { busy, error, run } = useAction();
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [size, setSize] = useState(format?.maxSize ?? 4);
  if (!format) return null;

  const me = members.find((m) => m.id === currentUserId);
  const teamIds = new Set(teams.map((t) => t.id));
  const loose = members.filter((m) => !m.teamId || !teamIds.has(m.teamId));
  const inTeam = (teamId: string) => members.filter((m) => m.teamId === teamId);
  const act = (fn: () => Promise<unknown>) => run(() => fn().then(() => {}));

  const moveSelect = (m: LobbyMember) => canManage && (
    <select
      value={m.teamId && teamIds.has(m.teamId) ? m.teamId : ''}
      onChange={(e) => act(() => assignTeam(lobby.id, e.target.value || null, m.id))}
      disabled={busy}
      aria-label={`Team for ${m.name}`}
      className="bg-white border-2 border-slate-100 rounded-md px-1 py-0.5 text-[10px] font-black text-slate-600 max-w-[7rem]"
    >
      <option value="">No team</option>
      {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
    </select>
  );

  const memberRow = (m: LobbyMember) => (
    <div key={m.id} className="flex items-center justify-between gap-2 text-sm">
      <span className="font-bold text-slate-700 truncate">{m.id === currentUserId ? 'You' : m.name}</span>
      <span className="flex items-center gap-1.5 shrink-0">
        {isAdmin
          ? <HandicapOverride lobby={lobby} member={m} profile={profile.get(m.id) ?? 0} />
          : <span className="text-[10px] font-black text-slate-400 uppercase">HCP {eventHandicap(m, profile)}</span>}
        {moveSelect(m)}
      </span>
    </div>
  );

  return (
    <div className="bg-white border-2 border-slate-100 rounded-2xl p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-slate-700 font-black text-xs uppercase tracking-widest">
          <Users size={14} /> Teams · {format.label}
        </div>
        <span className="text-[10px] font-black text-slate-400 uppercase">{format.minSize}-{format.maxSize} players</span>
      </div>

      {teams.length === 0 && (
        <p className="text-xs font-bold text-slate-400">No teams yet. Make one below{canManage ? ', or balance everyone into teams by handicap' : ''}.</p>
      )}

      {teams.map((team) => {
        const players = inTeam(team.id);
        const mine = me?.teamId === team.id;
        const ph = scramblePlayingHandicap(players.map((m) => eventHandicap(m, profile)), lobby.holes);
        const full = players.length >= format.maxSize;
        return (
          <div key={team.id} className={`rounded-xl border-2 p-3 space-y-2 ${mine ? 'bg-emerald-50 border-emerald-100' : 'bg-slate-50 border-slate-100'}`}>
            <div className="flex items-center justify-between gap-2">
              {renaming?.id === team.id ? (
                <form className="flex gap-1.5 flex-1" onSubmit={(e) => { e.preventDefault(); act(() => renameTeam(lobby.id, team.id, renaming.name)); setRenaming(null); }}>
                  <input autoFocus value={renaming.name} maxLength={40} onChange={(e) => setRenaming({ id: team.id, name: e.target.value })}
                    className="flex-1 min-w-0 bg-white border-2 border-slate-200 rounded-lg px-2 py-1 text-sm font-black" />
                  <button className="bg-emerald-600 text-white px-2 rounded-lg text-[10px] font-black uppercase">Save</button>
                </form>
              ) : (
                <div className="font-black text-slate-800 text-sm flex items-center gap-1.5 min-w-0">
                  <span className="truncate">{team.name}</span>
                  {(mine || canManage) && (
                    <button type="button" onClick={() => setRenaming({ id: team.id, name: team.name })} className="text-slate-300 hover:text-slate-600" title="Rename"><Pencil size={11} /></button>
                  )}
                </div>
              )}
              <span className={`text-[10px] font-black uppercase shrink-0 ${players.length < format.minSize ? 'text-amber-600' : 'text-slate-400'}`}>
                {players.length}/{format.maxSize}{ph !== null ? ` · PH ${ph}` : ''}
              </span>
            </div>

            <div className="space-y-1">
              {players.map(memberRow)}
              {players.length === 0 && <p className="text-[11px] font-bold text-slate-400">Empty</p>}
            </div>
            {players.length > 0 && players.length < format.minSize && (
              <p className="text-[10px] font-bold text-amber-700">Needs {format.minSize - players.length} more. A team this small can't play.</p>
            )}

            <TeamCoursePanel lobby={lobby} team={team} canChange={mine || canManage} />

            <div className="flex gap-1.5">
              {me && !mine && (
                <button type="button" onClick={() => act(() => assignTeam(lobby.id, team.id))} disabled={busy || full}
                  className="flex-1 flex items-center justify-center gap-1 bg-emerald-600 text-white p-2 rounded-lg font-black text-[10px] uppercase hover:bg-emerald-700 disabled:opacity-40">
                  <UserPlus size={12} /> {full ? 'Full' : 'Join team'}
                </button>
              )}
              {mine && (
                <button type="button" onClick={() => act(() => assignTeam(lobby.id, null))} disabled={busy}
                  className="flex-1 flex items-center justify-center gap-1 bg-slate-100 text-slate-600 p-2 rounded-lg font-black text-[10px] uppercase hover:bg-slate-200 disabled:opacity-50">
                  <LogOut size={12} /> Leave team
                </button>
              )}
              {(canManage || players.length === 0) && (
                <button type="button" onClick={() => { if (confirm(`Delete ${team.name}?`)) act(() => deleteTeam(lobby.id, team.id)); }} disabled={busy}
                  className="flex items-center justify-center bg-rose-50 text-rose-600 px-2.5 rounded-lg hover:bg-rose-100 disabled:opacity-50" title="Delete team">
                  <Trash2 size={12} />
                </button>
              )}
            </div>
          </div>
        );
      })}

      {loose.length > 0 && (
        <div className="rounded-xl border-2 border-dashed border-amber-200 bg-amber-50 p-3 space-y-1.5">
          <div className="text-[10px] font-black text-amber-700 uppercase flex items-center gap-1"><AlertTriangle size={11} /> Not in a team ({loose.length})</div>
          {loose.map(memberRow)}
        </div>
      )}

      {me && (
        <form className="flex gap-2" onSubmit={(e) => {
          e.preventDefault();
          const name = newName.trim();
          if (!name) return;
          act(() => createTeam(lobby.id, name)); setNewName('');
        }}>
          <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={40} placeholder="New team name"
            className="flex-1 min-w-0 bg-slate-50 border-2 border-slate-100 rounded-xl px-3 py-2 text-sm font-bold focus:border-emerald-500 outline-none" />
          <button disabled={busy || !newName.trim()} className="flex items-center gap-1 bg-slate-900 text-white px-3 rounded-xl font-black text-[10px] uppercase disabled:opacity-40">
            <Plus size={12} /> Make team
          </button>
        </form>
      )}

      {canManage && (
        <div className="flex items-center gap-2">
          <select value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Players per team"
            className="bg-slate-50 border-2 border-slate-100 rounded-xl px-2 py-2 text-xs font-black text-slate-600">
            {Array.from({ length: format.maxSize - format.minSize + 1 }, (_, i) => format.minSize + i).map((n) => (
              <option key={n} value={n}>Teams of {n}</option>
            ))}
          </select>
          <button type="button" disabled={busy || members.length < format.minSize}
            onClick={() => { if (teams.length === 0 || confirm('Replace the current teams with new, balanced ones?')) act(() => balanceTeams(lobby.id, size)); }}
            className="flex-1 flex items-center justify-center gap-1.5 bg-slate-100 text-slate-700 p-2.5 rounded-xl font-black text-[10px] uppercase hover:bg-slate-200 disabled:opacity-40">
            <Shuffle size={12} /> Balance by handicap
          </button>
        </div>
      )}

      <Status busy={busy} error={error} />
      <p className="text-[10px] text-slate-400 font-medium">
        Each team plays one ball and enters one card. Its Playing Handicap comes from its players' handicaps
        ({lobby.holes === 9 ? 'halved for 9 holes' : '18 holes'}); the lowest net score wins. Every player uses a credit at Start.
      </p>
    </div>
  );
}

const SAVE_DEBOUNCE_MS = 600;

// The team's one card. Any player on the team can enter a hole; changes
// from teammates appear as they're saved.
export function TeamScorecard({ lobby, team, card, members, currentUid, isSpectator, jumpTo }: {
  lobby: Lobby;
  team: Team | undefined;
  card: TeamCard | undefined;
  members: LobbyMember[];
  currentUid: string;
  isSpectator: boolean;
  jumpTo?: { hole: number; at: number } | null;
}) {
  const [activeHole, setActiveHole] = useState(() => jumpTo?.hole ?? firstMissingHole(card?.strokes, lobby.holes) ?? 1);
  // Once the card first arrives, start on the team's next hole.
  const placed = useRef(!!card || !!jumpTo);
  useEffect(() => {
    if (placed.current || !card) return;
    placed.current = true;
    setActiveHole(firstMissingHole(card.strokes, lobby.holes) ?? 1);
  }, [card, lobby.holes]);
  useEffect(() => {
    if (jumpTo) setActiveHole(jumpTo.hole);
  }, [jumpTo]);
  const [pending, setPending] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0); // bumped after a failed save, so it tries again
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(card);
  latest.current = card;

  useEffect(() => {
    if (!team || Object.keys(pending).length === 0) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const changes = pending;
      setSaving(true);
      setSaveError(null);
      saveTeamHoles(lobby.id, team.id, currentUid, latest.current, changes)
        .then(() => announceScoreSaved(lobby.id))
        .then(() => setPending((p) => {
          const next = { ...p };
          for (const [hole, value] of Object.entries(changes)) if (next[hole] === value) delete next[hole];
          return next;
        }))
        .catch((err) => { console.warn('Could not save team score:', err); setSaveError('Could not save. Check your signal; trying again.'); setTimeout(() => setRetry((n) => n + 1), 5000); })
        .finally(() => setSaving(false));
    }, SAVE_DEBOUNCE_MS);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [pending, retry, lobby.id, team, currentUid]);

  if (isSpectator || !team) {
    return (
      <div className="bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl p-5 text-center space-y-2">
        <Eye size={22} className="mx-auto text-slate-300" />
        <p className="text-sm font-bold text-slate-500">
          {isSpectator ? "You're watching this event (no credit was available when it started)." : "You're not in a team for this event."}
        </p>
        <p className="text-xs text-slate-400 font-medium">You can follow the leaderboard and map.</p>
      </div>
    );
  }
  if (team.unable) {
    return (
      <div className="bg-amber-50 border-2 border-amber-100 rounded-2xl p-5 text-center space-y-1">
        <AlertTriangle size={22} className="mx-auto text-amber-400" />
        <p className="text-sm font-bold text-amber-800">{team.name} didn't have enough players with a credit at Start, so it can't enter scores.</p>
      </div>
    );
  }

  const pars = teamPars(lobby, team);
  const strokes = { ...(card?.strokes || {}), ...pending };
  const nameOf = (uid: string) => uid === currentUid ? 'you' : members.find((m) => m.id === uid)?.name ?? 'a teammate';
  let total = 0, parPlayed = 0, holesPlayed = 0;
  for (let hole = 1; hole <= lobby.holes; hole++) {
    const v = strokes[String(hole)];
    if (v > 0) { total += v; parPlayed += pars[hole - 1] ?? DEFAULT_PAR; holesPlayed += 1; }
  }
  const key = String(activeHole);
  const value = strokes[key];
  const enteredBy = pending[key] !== undefined ? currentUid : card?.enteredBy?.[key];
  const setHole = (v: number) => setPending((p) => ({ ...p, [key]: Math.min(15, Math.max(1, v)) }));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-[10px] font-black uppercase text-slate-400 px-1">
        <span>{team.name}'s card</span>
        <span>Playing handicap {team.playingHandicap ?? 0}</span>
      </div>
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {Array.from({ length: lobby.holes }, (_, i) => i + 1).map((hole) => (
          <button key={hole} onClick={() => setActiveHole(hole)}
            className={`shrink-0 w-9 h-9 rounded-xl font-black text-sm flex items-center justify-center transition-colors ${
              activeHole === hole ? 'bg-emerald-600 text-white' : strokes[String(hole)] > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
            }`}>
            {hole}
          </button>
        ))}
      </div>

      <div className="bg-emerald-50 border-2 border-emerald-100 rounded-2xl p-6 flex items-center justify-between">
        <button onClick={() => setHole((value || 4) - 1)} aria-label="One fewer stroke"
          className="w-12 h-12 rounded-2xl bg-white border-2 border-emerald-200 text-emerald-700 flex items-center justify-center hover:bg-emerald-100">
          <Minus size={20} />
        </button>
        <div className="text-center">
          <div className="text-[10px] font-black text-emerald-600 uppercase tracking-widest">Hole {activeHole} · Par {pars[activeHole - 1] ?? DEFAULT_PAR}</div>
          <div className="text-5xl font-black text-emerald-900">{value || '-'}</div>
          <div className="text-[10px] font-bold text-emerald-500 uppercase">{enteredBy ? `Entered by ${nameOf(enteredBy)}` : 'Team strokes'}</div>
        </div>
        <button onClick={() => setHole((value || 3) + 1)} aria-label="One more stroke"
          className="w-12 h-12 rounded-2xl bg-white border-2 border-emerald-200 text-emerald-700 flex items-center justify-center hover:bg-emerald-100">
          <Plus size={20} />
        </button>
      </div>

      <div className="flex items-center justify-between px-1">
        <span className="text-xs font-bold text-slate-400">{holesPlayed} of {lobby.holes} holes</span>
        <span className="flex items-center gap-2 text-sm font-black text-slate-800">
          {saving && <Loader2 size={14} className="animate-spin text-slate-400" />}
          {total} strokes · {formatToPar(total - parPlayed)}
        </span>
      </div>
      {saveError && <p className="text-xs font-bold text-rose-600 text-center">{saveError}</p>}
    </div>
  );
}

function BasisToggle({ basis, onChange }: { basis: 'net' | 'gross'; onChange: (b: 'net' | 'gross') => void }) {
  return (
    <div className="flex gap-1 bg-slate-100 p-1 rounded-xl">
      {(['net', 'gross'] as const).map((b) => (
        <button key={b} type="button" onClick={() => onChange(b)}
          className={`flex-1 py-1.5 rounded-lg text-[10px] font-black uppercase ${basis === b ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500'}`}>
          {b === 'net' ? 'Net (wins)' : 'Gross'}
        </button>
      ))}
    </div>
  );
}

function TeamRows({ rows, basis, myTeamId, live, below, side }: {
  rows: TeamStandingRow[];
  basis: 'net' | 'gross';
  myTeamId?: string | null;
  live: boolean;
  below?: (row: TeamStandingRow) => ReactNode; // under the team's details
  side?: (row: TeamStandingRow) => ReactNode;  // under the score
}) {
  const tied = new Set(rows.map((r) => r.position).filter((p, i, all): p is number => p !== null && all.indexOf(p) !== i));
  if (rows.length === 0) {
    return <div className="text-center py-6 text-slate-400 text-sm font-bold">No teams yet.</div>;
  }
  return (
    <div className="space-y-2">
      {rows.map((row) => {
        const mine = row.teamId === myTeamId;
        const label = row.position === null ? '—' : tied.has(row.position) ? `T${row.position}` : `${row.position}`;
        const shown = basis === 'net' ? row.netToPar : row.toPar;
        const state = row.status === 'unable' ? 'Not enough players'
          : row.status === 'dnf' ? `DNF · ${row.holesPlayed} holes`
          : row.status === 'not_started' ? 'Not started'
          : row.status === 'finished' ? (live ? 'F' : `${row.total} strokes`) : `Thru ${row.holesPlayed}`;
        const placed = row.position !== null;
        return (
          <div key={row.teamId} className={`flex items-center justify-between gap-3 p-3 rounded-xl border-2 ${mine ? 'bg-emerald-50 border-emerald-100' : 'bg-slate-50 border-slate-100'}`}>
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-10 h-7 rounded-lg flex items-center justify-center shrink-0 font-black text-xs ${row.position === 1 ? 'bg-amber-100 text-amber-700' : 'bg-slate-200 text-slate-600'}`}>
                {row.position === 1 && !tied.has(1) ? <Trophy size={13} /> : label}
              </div>
              <div className="min-w-0">
                <div className="font-black text-slate-800 text-sm truncate flex items-center gap-1.5">
                  {row.name}
                  {row.countback && <span className="bg-violet-100 text-violet-700 px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase" title="Places decided on the last 9, 6, 3 and 1 holes">Countback</span>}
                </div>
                <div className="text-[10px] text-slate-400 font-bold truncate">{row.memberNames.join(', ')}</div>
                <div className="text-[10px] text-slate-400 font-bold uppercase">
                  {state}{placed || row.status === 'dnf' ? ` · PH ${row.playingHandicap}` : ''}
                  {basis === 'net' && placed ? ` · gross ${formatToPar(row.toPar)}` : ''}
                  {row.courseName ? ` · ${row.courseName} (par ${row.coursePar})` : ''}
                </div>
                {below?.(row)}
              </div>
            </div>
            <div className="flex flex-col items-end gap-1 shrink-0">
              {placed && (
                <div className={`text-lg font-black ${shown < 0 ? 'text-emerald-600' : 'text-slate-900'}`}>{formatToPar(shown)}</div>
              )}
              {side?.(row)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Live team standings. Net is pro rata for the holes played so far.
export function TeamLeaderboard({ lobby, teams, cards, members, myTeamId, canManage, now }: {
  lobby: Lobby;
  teams: Team[];
  cards: TeamCard[];
  members: LobbyMember[];
  myTeamId?: string | null;
  canManage: boolean;
  now: number;
}) {
  const [basis, setBasis] = useState<'net' | 'gross'>('net');
  const rows = useMemo(() => {
    const cardById = new Map(cards.map((c) => [c.id, c]));
    const tallies = teams.map((team) => ({
      teamId: team.id,
      name: team.name,
      memberNames: members.filter((m) => m.teamId === team.id && m.chargeStatus === 'charged').map((m) => m.name),
      strokes: cardById.get(team.id)?.strokes || {},
      pars: teamPars(lobby, team),
      playingHandicap: team.playingHandicap ?? 0,
      unable: !!team.unable,
      ...(team.course ? { courseName: team.course.name } : {}),
    }));
    return rankTeams(tallies, lobby.holes, 'live', basis);
  }, [teams, cards, members, lobby, basis]);

  // A team's last score: its card's last save, or when its players could start.
  const startMs = toMillis(lobby.startedAt) ?? now;
  const players = (teamId: string) => members.filter((m) => m.teamId === teamId && m.chargeStatus === 'charged');
  const lastScoreMs = (teamId: string) => toMillis(cards.find((c) => c.id === teamId)?.updatedAt)
    ?? Math.max(startMs, ...players(teamId).map((m) => toMillis(m.chargedAt) ?? 0));
  const playing = (row: TeamStandingRow) => row.status === 'playing' || row.status === 'not_started';
  const most = Math.max(0, ...rows.map((r) => r.holesPlayed));
  const behind = rows.filter((r) => r.teamId !== myTeamId && playing(r) && (now - lastScoreMs(r.teamId) >= QUIET_MS || r.holesPlayed < most - 1)).length;

  return (
    <div className="space-y-3">
      {canManage && <RemindBehindButton lobbyId={lobby.id} count={behind} />}
      <BasisToggle basis={basis} onChange={setBasis} />
      <TeamRows
        rows={rows}
        basis={basis}
        myTeamId={myTeamId}
        live
        below={(row) => (
          <div className="flex items-center gap-2">
            {playing(row) && <LastScore lastMs={lastScoreMs(row.teamId)} now={now} />}
            {canManage && row.status !== 'unable' && (() => {
              const ps = players(row.teamId);
              const on = ps.filter((m) => m.alertsOn).length;
              return <AlertBell on={on > 0} label={`${on}/${ps.length}`} />;
            })()}
          </div>
        )}
        side={(row) => canManage && row.teamId !== myTeamId && playing(row) ? <RemindButton lobbyId={lobby.id} unitId={row.teamId} name={row.name} /> : null}
      />
      <p className="text-[10px] text-slate-400 font-medium text-center">
        Net takes off each team's Playing Handicap, shared out over the holes played. Final ties go to countback.
      </p>
    </div>
  );
}

export function TeamStandingsList({ result, myTeamId }: { result: LobbyResult; myTeamId?: string | null }) {
  const [basis, setBasis] = useState<'net' | 'gross'>('net');
  const rows = (basis === 'net' ? result.teamStandings : result.teamStandingsGross) ?? [];
  return (
    <div className="space-y-3">
      <BasisToggle basis={basis} onChange={setBasis} />
      <TeamRows rows={rows} basis={basis} myTeamId={myTeamId} live={false} />
      {basis === 'gross' && <p className="text-[10px] text-slate-400 font-medium text-center">Shown for interest: the event is won on net.</p>}
    </div>
  );
}

