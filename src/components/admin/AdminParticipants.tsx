import { useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight, Loader2, Search, Users } from 'lucide-react';
import { EventAdminData, useEventAdminData } from '../../lib/eventAdmin';
import { PersonRow, personRows, searchPeople } from '../../lib/participantList';
import { Avatar, PlayerPanel } from './PlayerPanel';
import { RoundsMap } from './RoundsMap';

// Admin > Participants: find anyone by name or email, then open their
// profile to see everything about them and add or take back rounds.

const PAGE = 100;

const STATUS: Record<PersonRow['status'], { label: string; className: string }> = {
  verified: { label: 'Verified', className: 'bg-emerald-100 text-emerald-800' },
  pending: { label: 'Waiting for check', className: 'bg-blue-100 text-blue-800' },
  rejected: { label: 'Rejected', className: 'bg-rose-100 text-rose-800' },
  incomplete: { label: 'Profile incomplete', className: 'bg-slate-100 text-slate-600' },
};

export function AdminParticipants() {
  return <ParticipantsView data={useEventAdminData()} />;
}

export function ParticipantsView({ data }: { data: EventAdminData }) {
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const [mapRound, setMapRound] = useState<string | null>(null); // shown on the map instead of the list
  const everyone = useMemo(() => personRows(data.users, data.participants), [data.users, data.participants]);
  const found = useMemo(() => searchPeople(everyone, query), [everyone, query]);

  const panel = open && (
    <PlayerPanel
      key={open}
      uid={open}
      data={data}
      openRoundId={mapRound ?? undefined}
      onClose={() => { setOpen(null); setMapRound(null); }}
      onShowOnMap={(roundId) => { setOpen(null); setMapRound(roundId); }}
    />
  );
  const mapped = mapRound ? data.rounds.find((r) => r.round.id === mapRound) : undefined;

  if (mapped && !open) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={() => setOpen(mapped.round.userId)} className="flex items-center gap-1.5 text-sm font-bold text-blue-600 hover:underline">
          <ArrowLeft size={16} /> Back to {mapped.round.playerName}'s profile
        </button>
        <RoundsMap key={mapRound} data={data} focusRoundId={mapRound} onOpenPlayer={(uid, roundId) => { setMapRound(roundId); setOpen(uid); }} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-black text-slate-800 uppercase tracking-tighter flex items-center gap-2">
          <Users size={24} className="text-blue-600" /> Participants
        </h2>
        <p className="text-slate-500 font-medium text-sm">Open anyone to see their full profile and round history, and to add or take back rounds.</p>
      </div>

      <div className="relative">
        <Search size={20} className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }}
          placeholder="Search by name or email"
          aria-label="Search participants by name or email"
          className="w-full bg-white border-2 border-slate-100 rounded-2xl p-4 pl-14 font-bold text-slate-900 focus:border-blue-500 outline-none transition-colors shadow-sm"
        />
      </div>

      {data.loading ? (
        <div className="flex items-center justify-center gap-2 text-slate-500 font-bold p-12 bg-white rounded-3xl border-2 border-slate-100">
          <Loader2 className="animate-spin" size={18} /> Loading participants…
        </div>
      ) : (
        <>
          <p role="status" className="text-sm font-bold text-slate-500">
            {query.trim() ? `${found.length} of ${everyone.length} people` : `${everyone.length} people`}
          </p>
          <div className="bg-white rounded-3xl border-2 border-slate-100 overflow-hidden divide-y divide-slate-100">
            {found.length === 0 && (
              <p className="p-12 text-center text-slate-500 font-bold">
                {query.trim() ? `Nobody matches "${query.trim()}". Check the spelling, or try part of the email.` : 'Nobody has signed up yet.'}
              </p>
            )}
            {found.slice(0, shown).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setOpen(p.id)}
                className="w-full flex items-center gap-3 p-4 text-left hover:bg-slate-50 focus-visible:bg-blue-50 outline-none transition-colors"
              >
                <Avatar name={p.name || p.email} url={p.avatarUrl} size={40} />
                <span className="flex-1 min-w-0">
                  <span className="block font-black text-slate-900 truncate">{p.name || 'No name yet'}</span>
                  <span className="block text-xs font-bold text-slate-500 truncate">{p.email || 'No email on file'}</span>
                  <span className="flex flex-wrap gap-1.5 mt-1">
                    <Badge {...STATUS[p.status]} />
                    {p.admin && <Badge label="Admin" className="bg-violet-100 text-violet-800" />}
                    {p.suspended && <Badge label="Suspended" className="bg-red-100 text-red-800" />}
                  </span>
                </span>
                <span className="hidden md:block w-56 text-sm font-bold text-slate-500 truncate">{p.golfClub}</span>
                <span className="shrink-0 text-right">
                  <span className="block text-lg font-black text-slate-900 leading-none">{p.left}</span>
                  <span className="block text-[11px] font-bold text-slate-500">{p.left === 1 ? 'round' : 'rounds'} left</span>
                </span>
                <ChevronRight size={18} className="text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
          {found.length > shown && (
            <button
              type="button"
              onClick={() => setShown((n) => n + PAGE)}
              className="w-full p-3 rounded-xl text-sm font-black text-blue-600 hover:bg-blue-50"
            >
              Show more ({found.length - shown} left)
            </button>
          )}
        </>
      )}

      {panel}
    </div>
  );
}

function Badge({ label, className }: { label: string; className: string }) {
  return <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${className}`}>{label}</span>;
}
