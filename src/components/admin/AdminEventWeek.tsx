import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle, ClipboardCheck, Clock, Loader2, Map as MapIcon, MapPin, Megaphone, ShieldCheck, Trophy, Undo2 } from 'lucide-react';
import { useEventAdminData, EventAdminData } from '../../lib/eventAdmin';
import { buildRanking } from '../../lib/results';
import { verificationStatus } from '../../lib/profile';
import { eventWindow, GRACE_HOURS } from '../../lib/roundRules';
import { subscribeToEventSettings, DEFAULT_EVENT_SETTINGS } from '../../lib/eventSettingsService';
import { publishResults, unpublishResults } from '../../lib/roundsService';
import { EventSettings } from '../../types';
import { formatDay } from '../../lib/roundsMap';
import { RoundReview } from './RoundReview';
import { PlayerPanel, Avatar } from './PlayerPanel';
import { ClubMap, clubPins } from './ClubMap';
import { RoundsMap } from './RoundsMap';

// The admin Event Week area (CONTEXT.md: Event Week, Ranking, Published
// Results). Everything is worked out here from live rounds, users and
// courses; points are never stored, and buildRanking is the same function
// /api/rounds runs when an admin publishes.

type View = 'queue' | 'map' | 'ranking' | 'players' | 'publish';

export function AdminEventWeek() {
  const data = useEventAdminData();
  const [view, setView] = useState<View>('queue');
  const [openPlayer, setOpenPlayer] = useState<string | null>(null);
  const [openRound, setOpenRound] = useState<string | undefined>();
  const [mapRound, setMapRound] = useState<string | null>(null);
  const [settings, setSettings] = useState<EventSettings>(DEFAULT_EVENT_SETTINGS);
  const showOnMap = (roundId: string | null) => { setOpenPlayer(null); setOpenRound(undefined); setMapRound(roundId); setView('map'); };
  useEffect(() => subscribeToEventSettings(setSettings), []);

  const waiting = data.rounds.filter((r) => r.round.status === 'submitted');
  const pendingPlayers = [...data.users.values()].filter((u) => verificationStatus(u) === 'pending');

  const views: { id: View; label: string; icon: any; count?: number }[] = [
    { id: 'queue', label: 'Approval queue', icon: ClipboardCheck, count: waiting.length },
    { id: 'map', label: 'Rounds map', icon: MapPin },
    { id: 'ranking', label: 'Ranking', icon: Trophy },
    { id: 'players', label: 'Players & clubs', icon: MapIcon, count: pendingPlayers.length },
    { id: 'publish', label: 'Publish results', icon: Megaphone },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black text-slate-800 uppercase tracking-tighter flex items-center gap-2">
            <Trophy size={24} className="text-blue-600" /> Event Week
          </h2>
          <p className="text-slate-500 font-medium text-sm">
            <WeekSummary settings={settings} />
          </p>
        </div>
        <div className="flex gap-3 text-center">
          <Stat label="Rounds" value={data.rounds.length} />
          <Stat label="Waiting" value={waiting.length} tone={waiting.length ? 'amber' : undefined} />
          <Stat label="Ranked" value={data.ranking.rows.length} />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {views.map((v) => (
          <button
            key={v.id}
            onClick={() => { setMapRound(null); setView(v.id); }}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black uppercase tracking-tight transition-colors ${
              view === v.id ? 'bg-slate-900 text-white' : 'bg-white text-slate-500 border-2 border-slate-100 hover:bg-slate-50'
            }`}
          >
            <v.icon size={14} /> {v.label}
            {!!v.count && <span className={`px-1.5 rounded-full text-[10px] ${view === v.id ? 'bg-white text-slate-900' : 'bg-amber-100 text-amber-800'}`}>{v.count}</span>}
          </button>
        ))}
      </div>

      {data.loading ? (
        <div className="flex items-center justify-center gap-2 text-slate-400 font-bold p-12 bg-white rounded-3xl border-2 border-slate-100">
          <Loader2 className="animate-spin" size={18} /> Loading the Event Week…
        </div>
      ) : (
        <>
          {view === 'queue' && <Queue data={data} onOpenPlayer={setOpenPlayer} onShowOnMap={showOnMap} />}
          {view === 'map' && <RoundsMap key={mapRound ?? 'all'} data={data} focusRoundId={mapRound} onOpenPlayer={(uid, roundId) => { setOpenRound(roundId); setOpenPlayer(uid); }} />}
          {view === 'ranking' && <RankingView data={data} onOpenPlayer={setOpenPlayer} />}
          {view === 'players' && <PlayersView data={data} onOpenPlayer={setOpenPlayer} />}
          {view === 'publish' && <PublishView data={data} settings={settings} onOpenPlayer={setOpenPlayer} />}
        </>
      )}

      {openPlayer && <PlayerPanel key={openPlayer} uid={openPlayer} data={data} openRoundId={openRound} onClose={() => { setOpenPlayer(null); setOpenRound(undefined); }} onShowOnMap={showOnMap} />}
    </div>
  );
}

function WeekSummary({ settings }: { settings: EventSettings }) {
  const week = eventWindow(settings);
  if (!week) return <>The Event Week dates aren't set. Set them under Event Settings; until then no round can be submitted.</>;
  const deadline = new Date(week.deadline);
  return (
    <>
      Rounds played {formatDay(week.startDay)} to {formatDay(week.endDay)} count. Submissions close {deadline.toLocaleString()} ({GRACE_HOURS}-hour Grace Period).
      {settings.resultsPublishedAt && <> Results published {new Date(settings.resultsPublishedAt).toLocaleString()}.</>}
    </>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'amber' }) {
  return (
    <div className={`px-4 py-2 rounded-2xl border-2 ${tone === 'amber' ? 'bg-amber-50 border-amber-100' : 'bg-white border-slate-100'}`}>
      <div className="text-xl font-black text-slate-900 leading-none">{value}</div>
      <div className="text-[10px] font-black uppercase text-slate-400">{label}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Queue({ data, onOpenPlayer, onShowOnMap }: {
  data: EventAdminData;
  onOpenPlayer: (uid: string) => void;
  onShowOnMap: (roundId: string | null) => void;
}) {
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const queue = useMemo(
    () => data.rounds
      .filter((r) => r.round.status === 'submitted' && (!flaggedOnly || r.flags.length > 0))
      .sort((a, b) => b.flags.length - a.flags.length || a.round.submittedAt.localeCompare(b.round.submittedAt)),
    [data.rounds, flaggedOnly],
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-bold text-slate-500">Flagged rounds first, then oldest first. Once decided, a player's best round stays on the <button type="button" onClick={() => onShowOnMap(null)} className="text-blue-600 hover:underline">Rounds map</button>.</p>
        <label className="flex items-center gap-2 text-xs font-black uppercase text-slate-500">
          <input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} /> Flagged only
        </label>
      </div>
      {queue.length === 0 ? (
        <div className="flex flex-col items-center gap-2 p-12 bg-white rounded-3xl border-2 border-slate-100 text-slate-400 font-bold">
          <CheckCircle size={28} className="text-emerald-500" /> Nothing waiting for a check.
        </div>
      ) : (
        queue.map((r) => <RoundReview key={r.round.id} reviewed={r} onOpenPlayer={onOpenPlayer} onShowOnMap={onShowOnMap} />)
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function RankingView({ data, onOpenPlayer }: { data: EventAdminData; onOpenPlayer: (uid: string) => void }) {
  const [includeWaiting, setIncludeWaiting] = useState(false);
  const ranking = useMemo(() => {
    if (!includeWaiting) return data.ranking;
    const rounds = data.rounds.map((r) => (r.round.status === 'submitted' ? { ...r.round, status: 'approved' as const } : r.round));
    return buildRanking({ rounds, players: data.users, courses: data.courses, week: data.week, verifiedOnly: false });
  }, [includeWaiting, data]);

  const stats = (uid: string) => {
    const list = data.byUser.get(uid) ?? [];
    return {
      approved: list.filter((r) => r.round.status === 'approved').length,
      waiting: list.filter((r) => r.round.status === 'submitted').length,
      rejected: list.filter((r) => r.round.status === 'rejected').length,
      flags: list.filter((r) => r.round.status !== 'rejected').reduce((n, r) => n + r.flags.length, 0),
    };
  };
  const unranked = [...data.byUser.keys()].filter((uid) => !ranking.rows.some((row) => row.userId === uid));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-slate-500">Each player's Best Round, net Stableford, ties split on countback. Players see the places on the public leaderboard, but never these points.</p>
        <label className="flex items-center gap-2 text-xs font-black uppercase text-slate-500">
          <input type="checkbox" checked={includeWaiting} onChange={(e) => setIncludeWaiting(e.target.checked)} /> Include rounds waiting for a check
        </label>
      </div>

      <div className="bg-white rounded-3xl border-2 border-slate-100 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-widest text-slate-400">
            <tr>
              <th className="p-3 text-left w-14">Pos</th>
              <th className="p-3 text-left">Player</th>
              <th className="p-3 text-left hidden md:table-cell">Club</th>
              <th className="p-3 text-center hidden sm:table-cell">Rounds</th>
              <th className="p-3 text-center">Flags</th>
              <th className="p-3 text-right">Points</th>
            </tr>
          </thead>
          <tbody>
            {ranking.rows.length === 0 && (
              <tr><td colSpan={6} className="p-8 text-center text-slate-400 font-bold">No approved rounds yet.</td></tr>
            )}
            {ranking.rows.map((row) => {
              const s = stats(row.userId);
              return (
                <tr key={row.userId} className="border-t border-slate-50 hover:bg-slate-50/60">
                  <td className="p-3 font-black text-slate-900">{row.position}{row.countback && <span title="Decided on countback" className="text-[10px] text-slate-400"> cb</span>}</td>
                  <td className="p-3">
                    <button onClick={() => onOpenPlayer(row.userId)} className="flex items-center gap-2 text-left">
                      <Avatar name={row.name} url={row.avatarUrl} size={32} />
                      <span className="font-black text-slate-900 hover:text-blue-600">{row.name}</span>
                      {row.verified ? (
                        <ShieldCheck size={15} className="text-emerald-600" aria-label="Verified" />
                      ) : (
                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500">Not verified</span>
                      )}
                    </button>
                  </td>
                  <td className="p-3 text-slate-500 font-bold hidden md:table-cell">{row.golfClub}</td>
                  <td className="p-3 text-center text-xs font-bold text-slate-500 hidden sm:table-cell">
                    {s.approved} ✓{s.waiting ? <span className="text-amber-600"> · {s.waiting} waiting</span> : ''}{s.rejected ? <span className="text-red-500"> · {s.rejected} ✗</span> : ''}
                  </td>
                  <td className="p-3 text-center">
                    {s.flags ? <span className="inline-flex items-center gap-1 text-xs font-black text-amber-700"><AlertTriangle size={12} />{s.flags}</span> : <span className="text-slate-300">–</span>}
                  </td>
                  <td className="p-3 text-right text-lg font-black text-slate-900">{row.points}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {unranked.length > 0 && (
        <p className="text-xs font-bold text-slate-400">
          Not ranked yet (no {includeWaiting ? '' : 'approved '}round that can be scored):{' '}
          {unranked.map((uid, i) => (
            <span key={uid}>
              {i > 0 && ', '}
              <button className="text-blue-600 hover:underline" onClick={() => onOpenPlayer(uid)}>{data.users.get(uid)?.name || uid}</button>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function PlayersView({ data, onOpenPlayer }: { data: EventAdminData; onOpenPlayer: (uid: string) => void }) {
  const users = [...data.users.values()];
  const pins = useMemo(() => clubPins(data.users.values()), [data.users]);
  const pending = users.filter((u) => verificationStatus(u) === 'pending');
  const unplaced = users.filter((u) => u.clubPostcode && typeof u.clubLat !== 'number');

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
        <div className="space-y-2">
          <p className="text-sm font-bold text-slate-500">
            {pins.length} Home Clubs, {pins.reduce((n, p) => n + p.players.length, 0)} players. Click a pin to see who plays there.
          </p>
          <ClubMap pins={pins} onOpenPlayer={onOpenPlayer} />
          {unplaced.length > 0 && (
            <p className="text-xs font-bold text-slate-400">
              Not on the map (postcode not placed): {unplaced.map((u) => u.name || u.email).join(', ')}
            </p>
          )}
        </div>

        <div className="bg-white rounded-3xl border-2 border-slate-100 p-5 space-y-3 self-start">
          <h3 className="text-xs font-black text-slate-500 uppercase tracking-widest flex items-center gap-1"><Clock size={13} /> Waiting for verification ({pending.length})</h3>
          {pending.length === 0 && <p className="text-sm font-bold text-slate-300">Nobody waiting.</p>}
          <ul className="space-y-2">
            {pending.map((u) => (
              <li key={u.id}>
                <button onClick={() => onOpenPlayer(u.id)} className="w-full flex items-center gap-2 text-left p-2 rounded-xl hover:bg-slate-50">
                  <Avatar name={u.name} url={u.avatarUrl} size={30} />
                  <span className="min-w-0">
                    <span className="block font-black text-sm text-slate-900 truncate">{u.name}</span>
                    <span className="block text-[11px] font-bold text-slate-400 truncate">{u.golfClub} · CDH {u.cdhNumber}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function PublishView({ data, settings, onOpenPlayer }: { data: EventAdminData; settings: EventSettings; onOpenPlayer: (uid: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const preview = useMemo(
    () => buildRanking({ rounds: data.rounds.map((r) => r.round), players: data.users, courses: data.courses, week: data.week, verifiedOnly: true }),
    [data],
  );
  const week = eventWindow(settings);
  const open = week ? Date.now() <= week.deadline : false;
  const waiting = data.rounds.filter((r) => r.round.status === 'submitted').length;

  const fixing = data.rounds.filter((r) => r.round.status === 'needs_fix').length;

  const run = async (kind: 'publish' | 'unpublish') => {
    const question = kind === 'publish'
      ? `Publish the results for ${preview.rows.length} players? Everyone will be able to see places and points.${settings.resultsPublishedAt ? ' This replaces the results published earlier.' : ''}`
      : 'Take the published results down? Players will see the leaderboards again, without the winning points.';
    if (!window.confirm(question)) return;
    setBusy(true);
    setMessage(null);
    try {
      if (kind === 'publish') {
        const res = await publishResults();
        setMessage({ tone: 'ok', text: `Published ${res.count} players.` });
      } else {
        await unpublishResults();
        setMessage({ tone: 'ok', text: 'Results taken down.' });
      }
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'Something went wrong.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="bg-white rounded-3xl border-2 border-slate-100 p-5 space-y-3">
        <p className="text-sm font-bold text-slate-600">
          Publishing shows every Verified player's place and Best Round points on the leaderboard page. Unverified players and rounds still waiting for a check are left out. You can publish again after more changes, or take the results down.
        </p>
        <ul className="space-y-1 text-xs font-bold">
          {settings.resultsPublishedAt && (
            <li className="text-emerald-700 flex items-center gap-1"><CheckCircle size={13} /> Published {new Date(settings.resultsPublishedAt).toLocaleString()}</li>
          )}
          {open && <li className="text-amber-700 flex items-center gap-1"><AlertTriangle size={13} /> Submissions are still open until {new Date(week!.deadline).toLocaleString()}.</li>}
          {!week && <li className="text-amber-700 flex items-center gap-1"><AlertTriangle size={13} /> The Event Week dates aren't set.</li>}
          {fixing > 0 && <li className="text-amber-700 flex items-center gap-1"><AlertTriangle size={13} /> {fixing} round{fixing === 1 ? ' is' : 's are'} back with players to fix.</li>}
          {waiting > 0 && <li className="text-amber-700 flex items-center gap-1"><AlertTriangle size={13} /> {waiting} round{waiting === 1 ? '' : 's'} still waiting for a check.</li>}
          {preview.unverified.length > 0 && (
            <li className="text-amber-700 flex items-start gap-1">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              <span>
                Left out, not verified:{' '}
                {preview.unverified.map((uid, i) => (
                  <span key={uid}>{i > 0 && ', '}<button className="underline" onClick={() => onOpenPlayer(uid)}>{data.users.get(uid)?.name || uid}</button></span>
                ))}
              </span>
            </li>
          )}
        </ul>
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            disabled={busy || preview.rows.length === 0}
            onClick={() => run('publish')}
            className="flex items-center gap-2 bg-blue-600 text-white px-5 py-2.5 rounded-xl font-black text-xs uppercase hover:bg-blue-700 disabled:opacity-50"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Megaphone size={14} />}
            {settings.resultsPublishedAt ? 'Publish again' : 'Publish results'}
          </button>
          {settings.resultsPublishedAt && (
            <button
              disabled={busy}
              onClick={() => run('unpublish')}
              className="flex items-center gap-2 bg-slate-100 text-slate-700 px-5 py-2.5 rounded-xl font-black text-xs uppercase hover:bg-slate-200 disabled:opacity-50"
            >
              <Undo2 size={14} /> Unpublish
            </button>
          )}
        </div>
        {message && <p className={`text-xs font-bold ${message.tone === 'ok' ? 'text-emerald-700' : 'text-red-600'}`}>{message.text}</p>}
      </div>

      <div className="bg-white rounded-3xl border-2 border-slate-100 overflow-hidden">
        <p className="px-4 pt-4 text-[10px] font-black uppercase tracking-widest text-slate-400">What will be published</p>
        <table className="w-full text-sm">
          <tbody>
            {preview.rows.length === 0 && <tr><td className="p-6 text-center text-slate-400 font-bold">No Verified player has an approved round yet.</td></tr>}
            {preview.rows.map((row) => (
              <tr key={row.userId} className="border-t border-slate-50">
                <td className="p-3 w-12 font-black">{row.position}</td>
                <td className="p-3 font-black text-slate-900">{row.name}</td>
                <td className="p-3 text-slate-500 font-bold hidden sm:table-cell">{row.golfClub}</td>
                <td className="p-3 text-right font-black">{row.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
