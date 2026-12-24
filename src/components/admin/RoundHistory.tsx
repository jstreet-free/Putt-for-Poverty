import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { ReviewedRound } from '../../lib/eventAdmin';
import { formatDay } from '../../lib/roundsMap';
import { RoundReview, RoundStatusBadge } from './RoundReview';

// Every round a player has submitted, newest first. Opening one shows all
// they entered, with the admin's decisions and where it was played.
export function RoundHistory({ rounds, pinned, bestRoundId, openRoundId, onShowOnMap }: {
  rounds: ReviewedRound[];
  pinned: Set<string>;
  bestRoundId?: string;
  openRoundId?: string;
  onShowOnMap?: (roundId: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(openRoundId ?? null);

  return (
    <section className="space-y-3">
      <h4 className="text-sm font-black text-slate-700">Round history ({rounds.length})</h4>
      {rounds.length === 0 && <p className="text-sm font-bold text-slate-500">No rounds submitted.</p>}
      {rounds.map((r) => {
        const isOpen = open === r.round.id;
        return (
          <div key={r.round.id} className="space-y-2">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : r.round.id)}
              className={`w-full flex items-center gap-3 text-left p-4 rounded-2xl border-2 bg-white transition-colors ${isOpen ? 'border-blue-300' : 'border-slate-100 hover:border-blue-200'}`}
            >
              <span className="flex-1 min-w-0">
                <span className="block font-black text-slate-900 truncate">{r.course?.name ?? r.round.courseName}</span>
                <span className="block text-xs font-bold text-slate-500">{formatDay(r.round.datePlayed)} · marked by {r.round.markerName}</span>
                {(r.round.id === bestRoundId || pinned.has(r.round.id)) && (
                  <span className="flex flex-wrap gap-1.5 mt-1">
                    {r.round.id === bestRoundId && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Best round</span>}
                    {pinned.has(r.round.id) && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-violet-100 text-violet-900">Pinned to map</span>}
                  </span>
                )}
              </span>
              <span className="shrink-0 flex flex-col items-end gap-1">
                <span className="text-sm font-black text-slate-900">{r.scored ? `${r.scored.total} points` : 'No points yet'}</span>
                <RoundStatusBadge status={r.round.status} />
              </span>
              <ChevronDown size={18} className={`shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            {isOpen && <RoundReview reviewed={r} onShowOnMap={onShowOnMap} pinned={pinned.has(r.round.id)} detailed />}
          </div>
        );
      })}
    </section>
  );
}
