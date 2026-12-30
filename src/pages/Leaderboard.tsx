import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { User as FirebaseUser } from 'firebase/auth';
import { Flag, Search, ShieldCheck, Trophy, Users } from 'lucide-react';
import { db } from '../lib/firebase';
import { Participant, PublishedResults } from '../types';
import { FunRow, MainRow, pointsToNext } from '../lib/board';
import { useBoards } from '../lib/leaderboards';
import { useEventSettings } from '../lib/eventPromo';
import { eventWindow } from '../lib/roundRules';
import { useMyTotals } from '../lib/myTotals';
import { PlayerAvatar } from '../components/PlayerAvatar';

// Leaderboards (CONTEXT.md), open to anyone. The Leaderboard shows places by
// Best Round and no points, so nobody can work out what they need to win.
// The Points Race adds up every approved round. Once an admin publishes the
// results, they come first.

type Tab = 'results' | 'main' | 'points' | 'players';

export function Leaderboard({ user, start = 'main' }: { user: FirebaseUser | null; start?: Tab }) {
  const results = usePublishedResults();
  const [params, setParams] = useSearchParams();
  const asked = params.get('show') as Tab | null;
  const tabs: { id: Tab; label: string }[] = [
    ...(results ? [{ id: 'results' as const, label: 'Results' }] : []),
    { id: 'main', label: 'Leaderboard' },
    { id: 'points', label: 'Points Race' },
    { id: 'players', label: 'Players' },
  ];
  const tab = tabs.find((t) => t.id === asked)?.id ?? (results && start === 'main' ? 'results' : start);

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-6">
      <h1 className="text-4xl md:text-6xl font-black tracking-tight text-slate-900 text-center">THE <span className="text-emerald-600">LEADERBOARD</span></h1>
      {tab !== 'results' && (
        <div className="bg-emerald-50 border-2 border-emerald-200 rounded-2xl p-4 flex items-start gap-3">
          <Trophy size={22} className="text-emerald-700 shrink-0 mt-0.5" />
          <p className="text-slate-700 font-medium">
            <b className="text-slate-900">The Leaderboard decides the winner, not the Points Race.</b>{' '}
            Only your best round counts in the final result. <Link to="/rules" className="font-bold text-emerald-800 underline">See the rules</Link>
          </p>
        </div>
      )}
      <div role="tablist" aria-label="Leaderboards" className="flex gap-1 bg-slate-200/70 rounded-2xl p-1">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setParams({ show: t.id }, { replace: true })}
            className={`flex-1 min-w-0 py-3 px-1 rounded-xl text-sm font-black ${tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'results' && results && <ResultsView results={results} />}
      {(tab === 'main' || tab === 'points') && <Boards uid={user?.uid} fun={tab === 'points'} />}
      {tab === 'players' && <PlayersList user={user} />}
    </div>
  );
}

function usePublishedResults(): PublishedResults | null {
  const [results, setResults] = useState<PublishedResults | null>(null);
  useEffect(() => onSnapshot(
    doc(db, 'publishedResults', 'eventWeek'),
    (snap) => setResults(snap.exists() ? (snap.data() as PublishedResults) : null),
    () => setResults(null),
  ), []);
  return results;
}

function Boards({ uid, fun }: { uid?: string; fun: boolean }) {
  const { boards, loading, failed } = useBoards();
  const { settings } = useEventSettings();
  const mine = useMyTotals(uid, eventWindow(settings));
  if (loading) return <BoardSkeleton />;
  if (failed) return <p className="p-10 text-center font-bold text-slate-600 bg-white rounded-3xl border-2 border-slate-100">The leaderboard couldn't be loaded. Check your connection and refresh the page.</p>;
  return fun ? <FunBoard rows={boards.fun} uid={uid} mine={mine} /> : <MainBoard rows={boards.main} uid={uid} />;
}

export function MainBoard({ rows, uid }: { rows: MainRow[]; uid?: string }) {
  if (rows.length === 0) return <NoRounds />;
  const me = rows.find((r) => r.userId === uid);
  return (
    <div className="space-y-4">
      <p className="text-slate-600 font-medium text-center">
        Your best approved round decides your place, and the top place wins. Points stay secret until the results.
      </p>
      {me && !me.verified && (
        <p className="text-sm font-bold text-blue-900 bg-blue-50 rounded-xl px-4 py-3">An organiser still has to verify your membership. You need that to be in the final results.</p>
      )}
      <ol className="bg-white rounded-3xl border-2 border-slate-100 shadow-lg overflow-hidden divide-y divide-slate-100">
        {rows.map((r) => (
          <li key={r.userId} aria-current={r.userId === uid || undefined} className={`px-4 py-3 flex items-center gap-3 ${r.userId === uid ? 'bg-emerald-50' : ''}`}>
            <Place n={r.position} />
            <PlayerAvatar name={r.name} url={r.avatarUrl} />
            <Name name={r.name} club={r.golfClub} me={r.userId === uid} />
            {r.verified && <ShieldCheck size={18} className="text-emerald-600 shrink-0" role="img" aria-label="Verified" />}
          </li>
        ))}
      </ol>
      <p className="text-sm text-slate-500 text-center flex items-center justify-center gap-1.5"><ShieldCheck size={15} className="text-emerald-600" /> Verified players can win.</p>
    </div>
  );
}

export function FunBoard({ rows, uid, mine }: { rows: FunRow[]; uid?: string; mine: { rounds: number; points: number } | null }) {
  if (rows.length === 0) return <NoRounds />;
  const ranked = rows.filter((r) => r.points !== null);
  const oneRound = rows.filter((r) => r.points === null);
  const next = uid && mine && mine.rounds > 0 ? pointsToNext(rows, uid, mine.points) : null;
  return (
    <div className="space-y-4">
      <p className="text-slate-600 font-medium text-center">Every approved round adds its points here, so the more you play, the higher you climb. The winner is decided on the Leaderboard.</p>
      {mine && mine.rounds > 0 && (
        <div className="bg-emerald-700 text-white rounded-3xl p-5 flex flex-wrap items-center justify-between gap-3">
          <p><span className="text-4xl font-black tabular-nums">{mine.points}</span> <span className="font-bold">points from {mine.rounds} round{mine.rounds === 1 ? '' : 's'}</span></p>
          <p className="text-sm font-bold text-emerald-50">
            {mine.rounds === 1 && 'Only you can see your points until your second round. '}
            {next ? `${next.points} more to pass ${next.name}.` : ranked.length > 0 && mine.rounds > 1 ? "Nobody is above you." : ''}
          </p>
        </div>
      )}
      {ranked.length > 0 && (
        <ol className="bg-white rounded-3xl border-2 border-slate-100 shadow-lg overflow-hidden divide-y divide-slate-100">
          {ranked.map((r) => (
            <li key={r.userId} aria-current={r.userId === uid || undefined} className={`px-4 py-3 flex items-center gap-3 ${r.userId === uid ? 'bg-emerald-50' : ''}`}>
              <Place n={r.position!} />
              <PlayerAvatar name={r.name} url={r.avatarUrl} />
              <Name name={r.name} club={r.golfClub} me={r.userId === uid} />
              <span className="text-right shrink-0">
                <span className="block text-xl font-black text-slate-900 tabular-nums leading-tight">{r.points}</span>
                <span className="block text-xs font-bold text-slate-500">{r.rounds} rounds</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {oneRound.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-black text-slate-700">One round so far. Points show after the second.</h2>
          <ul className="flex flex-wrap gap-2">
            {oneRound.map((r) => (
              <li key={r.userId} className="flex items-center gap-2 bg-white border-2 border-slate-100 rounded-full pl-1 pr-3 py-1">
                <PlayerAvatar name={r.name} url={r.avatarUrl} className="w-8 h-8 text-sm" />
                <span className="text-sm font-bold text-slate-800">{r.name}{r.userId === uid && ' (you)'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Place({ n }: { n: number }) {
  const top = ({ 1: 'bg-orange-500 text-white', 2: 'bg-slate-300 text-slate-900', 3: 'bg-amber-200 text-amber-950' } as Record<number, string>)[n];
  return <span className={`w-10 h-10 rounded-full shrink-0 flex items-center justify-center font-black tabular-nums ${top ?? 'text-slate-600'}`}>{n}</span>;
}

function Name({ name, club, me }: { name: string; club?: string; me?: boolean }) {
  return (
    <span className="flex-1 min-w-0">
      <span className="block font-black text-slate-900 truncate">{name}{me && <span className="font-bold text-emerald-700"> (you)</span>}</span>
      {club && <span className="flex items-center gap-1 text-sm font-medium text-slate-500"><Flag size={12} className="shrink-0" /> <span className="truncate">{club}</span></span>}
    </span>
  );
}

function NoRounds() {
  return (
    <div className="bg-white rounded-3xl border-2 border-slate-100 p-10 text-center space-y-4">
      <p className="text-2xl font-black text-slate-900">Nobody is on the board yet</p>
      <p className="text-slate-600 font-medium">Players appear here as soon as an organiser approves their first round. It could be yours.</p>
      <Link to="/my-rounds" className="inline-block bg-emerald-600 text-white px-6 py-3 rounded-full font-bold hover:bg-emerald-700">Send a round</Link>
    </div>
  );
}

function BoardSkeleton() {
  return (
    <div role="status" aria-label="Loading the leaderboard" className="bg-white rounded-3xl border-2 border-slate-100 divide-y divide-slate-100">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="px-4 py-3 flex items-center gap-3 animate-pulse">
          <span className="w-10 h-10 rounded-full bg-slate-100" /><span className="w-11 h-11 rounded-full bg-slate-100" /><span className="h-4 w-40 rounded bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

function PlayersList({ user }: { user: FirebaseUser | null }) {
  const navigate = useNavigate();
  const [players, setPlayers] = useState<Participant[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => onSnapshot(collection(db, 'participants'), (snap) => {
    setPlayers(snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as Participant))
      .filter((p) => p.name)
      .sort((a, b) => a.name.localeCompare(b.name)));
    setLoading(false);
  }, () => setLoading(false)), []);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? players.filter((p) => p.name.toLowerCase().includes(q) || (p.golfClub || '').toLowerCase().includes(q)) : players;
  }, [players, search]);
  const clubs = new Set(players.map((p) => (p.golfClub || '').trim().toLowerCase()).filter(Boolean)).size;

  return (
    <div className="space-y-4">
      <p className="text-slate-600 font-medium text-center">
        {loading ? 'Loading...' : `${players.length} golfer${players.length === 1 ? '' : 's'} from ${clubs} club${clubs === 1 ? '' : 's'} taking part.`}
      </p>
      <div className="relative">
        <Search size={18} className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a player or club" aria-label="Find a player or club"
          className="w-full bg-white border-2 border-slate-200 rounded-2xl p-4 pl-12 font-bold text-slate-900 focus:border-emerald-500 outline-none" />
      </div>
      {shown.length > 0 ? (
        <ul className="bg-white rounded-3xl border-2 border-slate-100 shadow-lg overflow-hidden grid grid-cols-1 md:grid-cols-2">
          {shown.map((p) => (
            <li key={p.id} className="px-4 py-3 flex items-center gap-3 border-b border-slate-100">
              <PlayerAvatar name={p.name} url={p.avatarUrl} />
              <Name name={p.name} club={p.golfClub} me={p.id === user?.uid} />
            </li>
          ))}
        </ul>
      ) : !loading && (
        <div className="bg-white rounded-3xl border-2 border-slate-100 p-10 text-center space-y-4">
          <Users size={36} className="mx-auto text-emerald-500" />
          <p className="text-xl font-black text-slate-800">{search ? 'Nobody matches that.' : 'Be the first to sign up.'}</p>
          {!search && (
            <button type="button" onClick={() => navigate(user ? '/register' : '/login', user ? undefined : { state: { from: '/register' } })}
              className="bg-emerald-600 text-white px-8 py-3 rounded-full font-bold hover:bg-emerald-700">Get ready to play</button>
          )}
        </div>
      )}
    </div>
  );
}

function ResultsView({ results }: { results: PublishedResults }) {
  return (
    <div className="space-y-4">
      <p className="text-slate-600 font-medium text-center">
        The final result: each verified player's best checked round, net Stableford. Thank you to everyone who played for the children of Nechells.
      </p>

      <div className="bg-white rounded-[2rem] border-2 border-slate-100 shadow-xl overflow-hidden">
        <div className="p-5 bg-slate-50 border-b-2 border-slate-100 flex items-center justify-between text-xs font-black text-slate-400 uppercase tracking-widest">
          <span className="pl-3">Place · Player</span>
          <span className="pr-3">Points</span>
        </div>
        <div className="divide-y divide-slate-100">
          {results.rows.map((r) => (
            <div key={r.userId} className="p-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <span className="w-10 text-center font-black text-slate-400 shrink-0">{r.position}</span>
                <PlayerAvatar name={r.name} url={r.avatarUrl} className="w-12 h-12" />
                <div className="min-w-0">
                  <div className="font-black text-slate-800 text-lg truncate">{r.name}</div>
                  <div className="text-xs font-bold text-slate-400 uppercase flex items-center gap-1 truncate">
                    <Flag size={12} className="shrink-0" /> {r.golfClub}
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-2xl font-black text-slate-900">{r.points}</div>
                {r.countback && <div className="text-[9px] font-black text-slate-400 uppercase">on countback</div>}
              </div>
            </div>
          ))}
          {results.rows.length === 0 && <p className="p-12 text-center font-bold text-slate-400">No results to show.</p>}
        </div>
      </div>
    </div>
  );
}
