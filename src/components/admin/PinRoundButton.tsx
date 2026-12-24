import { useState } from 'react';
import { Loader2, Pin, PinOff } from 'lucide-react';
import { db } from '../../lib/firebase';
import { setRoundPinned } from '../../lib/pinnedRounds';

// Keeps one round on the Rounds map, even after the player beats it.
export function PinRoundButton({ userId, roundId, pinned, wide = false }: { userId: string; roundId: string; pinned: boolean; wide?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const toggle = async () => {
    setBusy(true);
    setError(false);
    try {
      await setRoundPinned(db, userId, roundId, !pinned);
    } catch (err) {
      console.error(err);
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={wide ? 'w-full' : ''}>
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={pinned}
        className={`flex items-center justify-center gap-1.5 rounded-xl border-2 font-bold disabled:opacity-50 ${wide ? 'w-full py-1.5 text-xs' : 'px-4 py-2 text-sm'} ${pinned ? 'bg-violet-100 border-violet-200 text-violet-900 hover:bg-violet-200' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'}`}
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : pinned ? <PinOff size={14} /> : <Pin size={14} />}
        {pinned ? 'Unpin from map' : 'Pin to map'}
      </button>
      {error && <p role="alert" className="text-xs font-bold text-red-600 mt-1 mb-0">Could not save the pin. Try again.</p>}
    </div>
  );
}
