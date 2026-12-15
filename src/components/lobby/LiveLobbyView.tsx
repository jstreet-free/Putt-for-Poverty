import { useEffect, useState } from 'react';
import { Lobby, LobbyMember, Scorecard as ScorecardDoc } from '../../types';
import { subscribeToScorecards } from '../../lib/lobbyService';
import { firstMissingHole, missingHoleList, toMillis, useNow } from '../../lib/reminders';
import { CardCheckBanner, NextHoleCard } from './Reminders';
import { Scorecard } from './Scorecard';
import { LobbyLeaderboard } from './LobbyLeaderboard';
import { LobbyMap } from './LobbyMap';
import { HostCoursePanel, MyCoursePanel } from './CoursePanels';
import { getPlayerPars, sumPars } from '../../lib/lobbyScoring';
import { isTeamFormat } from '../../lib/teamScoring';
import { formatLabel, TeamCoursePanel, TeamLeaderboard, teamPars, TeamScorecard, useTeams } from './Teams';
import { Trophy, MapPin, Target, Flag, Loader2, ClipboardList, Lock } from 'lucide-react';

type Tab = 'scorecard' | 'leaderboard' | 'map';

export function LiveLobbyView({ lobby, members, currentUser, isSpectator, canManage, onFinish, busy }: {
  lobby: Lobby;
  members: LobbyMember[];
  currentUser: { uid: string; name: string; avatarUrl?: string };
  isSpectator: boolean;
  canManage: boolean;
  // lock: make the results final now (skip or end the Card Check).
  onFinish: (lock: boolean) => void;
  busy: boolean;
}) {
  const [tab, setTab] = useState<Tab>(isSpectator ? 'leaderboard' : 'scorecard');
  const myMember = members.find((m) => m.id === currentUser.uid);
  // This player's Player Course pars if they have one, else the event's.
  const pars = getPlayerPars(lobby, myMember);
  const [showPars, setShowPars] = useState(false);
  const teamEvent = isTeamFormat(lobby.format);
  const { teams, cards } = useTeams(teamEvent ? lobby.id : null, true);
  const myTeam = teamEvent ? teams.find((t) => t.id === myMember?.teamId) : undefined;
  const myCard = myTeam ? cards.find((c) => c.id === myTeam.id) : undefined;
  const now = useNow();
  const [jump, setJump] = useState<{ hole: number; at: number } | null>(null);

  // Individual cards, for the leaderboard and this player's next hole.
  const [scorecards, setScorecards] = useState<ScorecardDoc[]>([]);
  useEffect(() => {
    if (teamEvent) return;
    const unsub = subscribeToScorecards(lobby.id, setScorecards, (err) =>
      console.warn(`Could not load scorecards for lobby ${lobby.id}:`, err));
    return () => unsub();
  }, [lobby.id, teamEvent]);

  // What this player (or their team) still has to enter.
  const keepsCard = !isSpectator && !!myMember && (!teamEvent || (!!myTeam && !myTeam.unable));
  const myStrokes = teamEvent ? myCard?.strokes : scorecards.find((c) => c.userId === currentUser.uid)?.strokes;
  const nextHole = keepsCard ? firstMissingHole(myStrokes, lobby.holes) : null;
  const myLastMs = toMillis(teamEvent ? myCard?.updatedAt : scorecards.find((c) => c.userId === currentUser.uid)?.updatedAt)
    ?? Math.max(toMillis(lobby.startedAt) ?? now, toMillis(myMember?.chargedAt) ?? 0);
  const cardCheckEndsMs = toMillis(lobby.cardCheckEndsAt);
  const enter = (hole: number) => { setTab('scorecard'); setJump({ hole, at: Date.now() }); };

  const TABS: { id: Tab; label: string; icon: any }[] = [
    { id: 'scorecard', label: 'Scorecard', icon: Target },
    { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
    { id: 'map', label: 'Map', icon: MapPin },
  ];

  return (
    <div className="space-y-4">
      {cardCheckEndsMs ? (
        <CardCheckBanner
          endsMs={cardCheckEndsMs}
          now={now}
          missing={keepsCard ? missingHoleList(myStrokes, lobby.holes) : null}
          isTeam={teamEvent}
          onEnter={() => nextHole && enter(nextHole)}
        />
      ) : nextHole && (
        <NextHoleCard hole={nextHole} lastMs={myLastMs} now={now} isTeam={teamEvent} onEnter={() => enter(nextHole)} />
      )}

      <div className="flex gap-1 bg-slate-100 p-1 rounded-2xl">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-black uppercase transition-colors ${
              tab === t.id ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500'
            }`}
          >
            <t.icon size={13} />
            {t.label}
          </button>
        ))}
      </div>

      {/* Kept mounted across tabs so its location check and "not now" stick. */}
      {teamEvent && tab === 'scorecard' && myTeam && !isSpectator && !myTeam.unable && (
        <div className="bg-white border-2 border-slate-100 rounded-2xl p-4">
          <TeamCoursePanel lobby={lobby} team={myTeam} canChange={!myCard || canManage} />
        </div>
      )}
      {teamEvent && tab === 'scorecard' && (
        <TeamScorecard lobby={lobby} team={myTeam} card={myCard} members={members} currentUid={currentUser.uid} isSpectator={isSpectator} jumpTo={jump} />
      )}
      {teamEvent && tab === 'leaderboard' && (
        <TeamLeaderboard lobby={lobby} teams={teams} cards={cards} members={members} myTeamId={myTeam?.id} canManage={canManage} now={now} />
      )}

      {!teamEvent && !isSpectator && myMember && (
        <div className={tab === 'scorecard' ? '' : 'hidden'}>
          <MyCoursePanel lobby={lobby} member={myMember} suggest />
        </div>
      )}
      {!teamEvent && tab === 'scorecard' && (
        <Scorecard lobbyId={lobby.id} holes={lobby.holes} pars={pars} player={currentUser} isSpectator={isSpectator} jumpTo={jump} />
      )}
      {!teamEvent && tab === 'leaderboard' && (
        <LobbyLeaderboard lobby={lobby} members={members} cards={scorecards} currentUserId={currentUser.uid} canManage={canManage} now={now} />
      )}
      {tab === 'map' && (
        <LobbyMap lobbyId={lobby.id} members={members} currentUserId={currentUser.uid} />
      )}

      <div className="text-xs text-slate-400 font-medium flex items-center gap-1.5 justify-center">
        <Flag size={12} />
        {teamEvent
          ? <>{formatLabel(lobby)} · {lobby.holes} holes · {myTeam ? `team par ${sumPars(teamPars(lobby, myTeam))} · ` : ''}lowest net score wins</>
          : <>{lobby.holes}-hole round · your par {sumPars(pars)} · lowest score to par wins</>}
      </div>

      {canManage && (
        <div className="space-y-3">
          <button
            onClick={() => setShowPars((v) => !v)}
            className="w-full flex items-center justify-center gap-2 bg-slate-100 text-slate-600 p-3 rounded-xl font-black text-xs uppercase hover:bg-slate-200 transition-colors"
          >
            <ClipboardList size={14} />
            {showPars ? 'Hide event course' : 'Event course'}
          </button>
          {showPars && <HostCoursePanel lobby={lobby} />}
          {showPars && teamEvent && teams.map((team) => (
            <div key={team.id} className="bg-slate-50 border-2 border-slate-100 rounded-2xl p-4 space-y-1">
              <div className="text-[10px] font-black text-slate-500 uppercase">{team.name}</div>
              <TeamCoursePanel lobby={lobby} team={team} canChange />
            </div>
          ))}
        </div>
      )}

      {canManage && (
        <div className="space-y-1.5">
          <button
            onClick={() => onFinish(!!cardCheckEndsMs)}
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 bg-slate-900 text-white p-3.5 rounded-2xl font-black text-sm uppercase hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : cardCheckEndsMs ? <Lock size={16} /> : <Trophy size={16} />}
            {busy ? 'Finishing...' : cardCheckEndsMs ? 'Make results final now' : 'Finish Event'}
          </button>
          <p className="text-[10px] text-slate-400 font-medium text-center">
            {cardCheckEndsMs
              ? 'Otherwise the results become final on their own when the card check ends.'
              : 'If any card has missing holes, those players get 30 minutes to fill them in before the results are final.'}
          </p>
        </div>
      )}
    </div>
  );
}
