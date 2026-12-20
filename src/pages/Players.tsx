import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import type { User as FirebaseUser } from 'firebase/auth';
import { Flag, Heart, Search, User, Users } from 'lucide-react';
import { db } from '../lib/firebase';
import { Participant, PublishedResults } from '../types';

// The Players List (CONTEXT.md): during the Event Week, who is taking part,
// in no ranked order and without points, so nobody gives up on seeing where
// they stand. Once an admin publishes the results, the same page shows them.
export function Players({ user }: { user: FirebaseUser | null }) {
  const results = usePublishedResults();
  return results ? <ResultsView results={results} /> : <PlayersList user={user} />;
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

function Avatar({ url }: { url?: string }) {
  return (
    <div className="w-12 h-12 bg-slate-200 rounded-full flex items-center justify-center overflow-hidden shrink-0">
      {url ? <img src={url} alt="" className="w-full h-full object-cover" /> : <User className="text-slate-400" size={24} />}
    </div>
  );
}

function PlayersList({ user }: { user: FirebaseUser | null }) {
  const navigate = useNavigate();
  const [players, setPlayers] = useState<Participant[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Participant records are public and hold no points (firestore.rules).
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
    <div className="max-w-4xl mx-auto px-4 py-12 space-y-10">
      <div className="text-center space-y-4">
        <div className="inline-flex items-center gap-2 bg-emerald-100 text-emerald-700 px-4 py-1.5 rounded-full text-xs font-black uppercase tracking-widest">
          <Heart size={14} /> Playing for charity
        </div>
        <h1 className="text-5xl md:text-6xl font-black tracking-tight text-slate-900">THE <span className="text-emerald-600">PLAYERS</span></h1>
        <p className="text-slate-500 font-medium text-lg">
          {loading ? 'Loading...' : `${players.length} golfer${players.length === 1 ? '' : 's'} from ${clubs} club${clubs === 1 ? '' : 's'} taking part.`}
        </p>
        <p className="text-sm text-slate-400 font-medium max-w-xl mx-auto">
          Scores stay private during the Event Week. Every round is checked by the organisers, and the results are shared once the week is over.
        </p>
      </div>

      <div className="relative">
        <Search size={18} className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Find a player or club"
          className="w-full bg-white border-2 border-slate-100 rounded-2xl p-4 pl-12 font-bold text-slate-900 focus:border-emerald-500 outline-none shadow-sm"
        />
      </div>

      <div className="bg-white rounded-[2rem] border-2 border-slate-100 shadow-xl overflow-hidden">
        {shown.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 divide-slate-100">
            {shown.map((p, i) => (
              <motion.div
                key={p.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: Math.min(i, 20) * 0.02 }}
                className="p-5 flex items-center gap-4 md:border-b md:border-slate-100"
              >
                <Avatar url={p.avatarUrl} />
                <div className="min-w-0">
                  <div className="font-black text-slate-800 text-lg truncate">{p.name}</div>
                  <div className="text-xs font-bold text-slate-400 uppercase flex items-center gap-1 truncate">
                    <Flag size={12} className="shrink-0" /> {p.golfClub}
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        ) : (
          <div className="p-16 text-center space-y-4">
            <div className="w-20 h-20 bg-emerald-50 rounded-full flex items-center justify-center mx-auto text-emerald-400">
              <Users size={40} />
            </div>
            <p className="text-xl font-black text-slate-800">{search ? 'Nobody matches that.' : loading ? '' : 'Be the first to sign up!'}</p>
            {!search && !loading && (
              <button
                onClick={() => navigate(user ? '/register' : '/login', user ? undefined : { state: { from: '/register' } })}
                className="inline-block bg-emerald-600 text-white px-8 py-3 rounded-full font-bold hover:bg-emerald-700 transition-colors"
              >
                Get ready to play
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ResultsView({ results }: { results: PublishedResults }) {
  return (
    <div className="max-w-4xl mx-auto px-4 py-12 space-y-10">
      <div className="text-center space-y-4">
        <div className="inline-flex items-center gap-2 bg-emerald-100 text-emerald-700 px-4 py-1.5 rounded-full text-xs font-black uppercase tracking-widest">
          <Heart size={14} /> Event Week results
        </div>
        <h1 className="text-5xl md:text-6xl font-black tracking-tight text-slate-900">THE <span className="text-emerald-600">RESULTS</span></h1>
        <p className="text-slate-500 font-medium text-lg">
          Each player's best checked round, net Stableford. Thank you to everyone who played for the children of Nechells.
        </p>
      </div>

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
                <Avatar url={r.avatarUrl} />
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
