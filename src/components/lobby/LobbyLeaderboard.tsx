import { useMemo } from 'react';
import { Lobby, LobbyMember, Scorecard } from '../../types';
import { toMillis } from '../../lib/reminders';
import { AlertBell, LastScore, RemindBehindButton, RemindButton } from './Reminders';
import { formatToPar, getPlayerPars, hasOwnPars, rankScorecards, sumPars, tallyStrokes } from '../../lib/lobbyScoring';
import { MapPin, Trophy } from 'lucide-react';
import { lobbyCourse, memberCourse, useCourses } from '../../lib/courses';
import { UncheckedBadge } from './CoursePanels';

// Each player is ranked on their own par (players in one event can be at
// different clubs), so a score to par compares fairly across courses.
// The host (canManage) also sees who reminders reach, and can send one.
export function LobbyLeaderboard({ lobby, members, cards, currentUserId, canManage, now }: {
  lobby: Lobby;
  members: LobbyMember[];
  cards: Scorecard[];
  currentUserId: string;
  canManage: boolean;
  now: number;
}) {
  const lobbyId = lobby.id;
  const holes = lobby.holes;
  const { byId: coursesById } = useCourses();
  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  // Each player's course, whether it's checked, and whether an admin moved
  // them onto it after they'd scored: shown so everyone can see it.
  const courseNote = (userId: string) => {
    const member = memberById.get(userId);
    const ref = memberCourse(member) ?? lobbyCourse(lobby);
    const course = ref ? coursesById.get(ref.id) : undefined;
    return { unchecked: !!course && !course.checked, changedByAdmin: !!member?.courseChangedByAdmin };
  };

  // When each player last entered a score: their card's last save, or
  // when they could start (the event's start, or a late join).
  const startMs = toMillis(lobby.startedAt) ?? now;
  const lastScoreMs = (userId: string) => {
    const card = cards.find((c) => c.userId === userId);
    return toMillis(card?.updatedAt) ?? Math.max(startMs, toMillis(memberById.get(userId)?.chargedAt) ?? 0);
  };

  const standings = useMemo(() => {
    const memberById = new Map(members.map((m) => [m.id, m]));
    // Every charged player is listed, so someone with no score yet shows
    // up (and can be reminded) instead of being missing from the board.
    const withCards = [
      ...cards.filter((c) => memberById.get(c.userId)?.chargeStatus === 'charged'),
      ...members
        .filter((m) => m.chargeStatus === 'charged' && !cards.some((c) => c.userId === m.id))
        .map((m) => ({ id: m.id, userId: m.id, name: m.name, avatarUrl: m.avatarUrl, strokes: {}, total: 0, holesPlayed: 0, updatedAt: null } as Scorecard)),
    ];
    const tallies = withCards.map((card) => {
      const member = memberById.get(card.userId);
      const pars = getPlayerPars(lobby, member);
      const ownPar = hasOwnPars(lobby, member);
      return {
        userId: card.userId,
        name: card.name,
        avatarUrl: card.avatarUrl,
        coursePar: ownPar ? sumPars(pars) : undefined,
        clubName: ownPar ? memberCourse(member)?.name : undefined,
        ...tallyStrokes(card.strokes || {}, pars, holes),
      };
    });
    return rankScorecards(tallies, holes, 'live');
  }, [cards, lobby, members, holes]);

  // A shared position (T2) is shown with a "T" prefix, as on a real board.
  const tiedPositions = useMemo(() => {
    const counts = new Map<number, number>();
    standings.forEach((row) => {
      if (row.position !== null) counts.set(row.position, (counts.get(row.position) ?? 0) + 1);
    });
    return new Set([...counts.entries()].filter(([, n]) => n > 1).map(([p]) => p));
  }, [standings]);

  const behind = useMemo(() => {
    const most = Math.max(0, ...standings.map((r) => r.holesPlayed));
    return standings.filter((r) => r.userId !== currentUserId && r.holesPlayed < holes
      && (now - lastScoreMs(r.userId) >= 15 * 60 * 1000 || r.holesPlayed < most - 1)).length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [standings, now, cards]);

  if (standings.length === 0) {
    return (
      <div className="text-center py-6 text-slate-400 text-sm font-bold">
        No scores yet — first strokes will show up here.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {canManage && <RemindBehindButton lobbyId={lobbyId} count={behind} />}
      {standings.map((row) => {
        const isMe = row.userId === currentUserId;
        const label = row.position === null
          ? '—'
          : tiedPositions.has(row.position) ? `T${row.position}` : `${row.position}`;
        const thru = row.status === 'finished' ? 'F'
          : row.status === 'playing' ? `Thru ${row.holesPlayed}`
          : row.status === 'dnf' ? 'DNF'
          : '—';
        return (
          <div
            key={row.userId}
            className={`flex items-center justify-between gap-3 p-3 rounded-xl border-2 ${
              isMe ? 'bg-emerald-50 border-emerald-100' : 'bg-slate-50 border-slate-100'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-9 h-7 rounded-lg flex items-center justify-center shrink-0 font-black text-xs ${
                row.position === 1 ? 'bg-amber-100 text-amber-700' : 'bg-slate-200 text-slate-600'
              }`}>
                {row.position === 1 ? <Trophy size={13} /> : label}
              </div>
              <div className="min-w-0">
                <div className="font-black text-slate-800 text-sm truncate">
                  {isMe ? 'You' : row.name}
                </div>
                <div className="text-[10px] text-slate-400 font-bold uppercase flex items-center gap-1.5">
                  {thru} · {row.total} strokes
                  {canManage && <AlertBell on={memberById.get(row.userId)?.alertsOn} />}
                </div>
                {row.status !== 'finished' && <div><LastScore lastMs={lastScoreMs(row.userId)} now={now} /></div>}
                {row.coursePar !== undefined && (
                  <div className="text-[10px] text-emerald-600 font-bold uppercase flex items-center gap-1 truncate">
                    <MapPin size={9} className="shrink-0" />
                    {row.clubName || 'Own course'} · par {row.coursePar}
                  </div>
                )}
                {(() => {
                  const note = courseNote(row.userId);
                  if (!note.unchecked && !note.changedByAdmin) return null;
                  return (
                    <div className="flex items-center gap-1 mt-0.5">
                      {note.unchecked && <UncheckedBadge />}
                      {note.changedByAdmin && (
                        <span className="bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase">Course changed by admin</span>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
            <div className="flex flex-col items-end gap-1 shrink-0">
              <div className={`text-lg font-black ${
                row.status === 'not_started' ? 'text-slate-300' : row.toPar < 0 ? 'text-emerald-600' : 'text-slate-900'
              }`}>
                {row.status === 'not_started' ? '—' : formatToPar(row.toPar)}
              </div>
              {canManage && !isMe && row.status !== 'finished' && <RemindButton lobbyId={lobbyId} unitId={row.userId} name={row.name} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}
