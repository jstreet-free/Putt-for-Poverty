import { useState } from 'react';
import { Lobby, LobbyMember } from '../../types';
import { Scorecard } from './Scorecard';
import { LobbyLeaderboard } from './LobbyLeaderboard';
import { LobbyMap } from './LobbyMap';
import { HostCoursePanel, MyCoursePanel } from './CoursePanels';
import { getPlayerPars, sumPars } from '../../lib/lobbyScoring';
import { isTeamFormat } from '../../lib/teamScoring';
import { formatLabel, TeamCoursePanel, TeamLeaderboard, teamPars, TeamScorecard, useTeams } from './Teams';
import { Trophy, MapPin, Target, Flag, Loader2, ClipboardList } from 'lucide-react';

type Tab = 'scorecard' | 'leaderboard' | 'map';

export function LiveLobbyView({ lobby, members, currentUser, isSpectator, canManage, onFinish, busy }: {
  lobby: Lobby;
  members: LobbyMember[];
  currentUser: { uid: string; name: string; avatarUrl?: string };
  isSpectator: boolean;
  canManage: boolean;
  onFinish: () => void;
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

  const TABS: { id: Tab; label: string; icon: any }[] = [
    { id: 'scorecard', label: 'Scorecard', icon: Target },
    { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
    { id: 'map', label: 'Map', icon: MapPin },
  ];

  return (
    <div className="space-y-4">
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
        <TeamScorecard lobby={lobby} team={myTeam} card={myCard} members={members} currentUid={currentUser.uid} isSpectator={isSpectator} />
      )}
      {teamEvent && tab === 'leaderboard' && (
        <TeamLeaderboard lobby={lobby} teams={teams} cards={cards} members={members} myTeamId={myTeam?.id} />
      )}

      {!teamEvent && !isSpectator && myMember && (
        <div className={tab === 'scorecard' ? '' : 'hidden'}>
          <MyCoursePanel lobby={lobby} member={myMember} suggest />
        </div>
      )}
      {!teamEvent && tab === 'scorecard' && (
        <Scorecard lobbyId={lobby.id} holes={lobby.holes} pars={pars} player={currentUser} isSpectator={isSpectator} />
      )}
      {!teamEvent && tab === 'leaderboard' && (
        <LobbyLeaderboard lobby={lobby} members={members} currentUserId={currentUser.uid} />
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
        <button
          onClick={onFinish}
          disabled={busy}
          className="w-full flex items-center justify-center gap-2 bg-slate-900 text-white p-3.5 rounded-2xl font-black text-sm uppercase hover:bg-slate-800 transition-colors disabled:opacity-50"
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Trophy size={16} />}
          {busy ? 'Finishing...' : 'Finish Event'}
        </button>
      )}
    </div>
  );
}
