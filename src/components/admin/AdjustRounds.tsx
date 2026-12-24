import { useState } from 'react';
import { CheckCircle, Loader2, Minus, Plus } from 'lucide-react';
import { auth, db } from '../../lib/firebase';
import { MAX_ROUNDS_AT_ONCE, RoundsError, adjustRounds, parseRoundCount } from '../../lib/adjustRounds';

const label = (n: number) => `${n} ${n === 1 ? 'round' : 'rounds'}`;

// Lets an admin add rounds to a player without a card payment, or take back
// ones the player hasn't used.
export function AdjustRounds({ uid, name, unused, onChanged }: {
  uid: string;
  name?: string;
  unused: number;
  onChanged?: (change: number, on: 'participant' | 'pending') => void;
}) {
  const [value, setValue] = useState('1');
  const [busy, setBusy] = useState<'add' | 'take' | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const count = parseRoundCount(value);
  const available = Math.max(0, unused);

  const change = async (action: 'add' | 'take') => {
    if (count === null) return;
    const who = name || 'this player';
    if (!confirm(action === 'add'
      ? `Add ${label(count)} to ${who} for free?`
      : `Take back ${label(count)} from ${who}? This doesn't refund any payment.`)) return;
    setBusy(action);
    setDone(null);
    setError(null);
    try {
      const signed = action === 'add' ? count : -count;
      const on = await adjustRounds(db, uid, signed, auth.currentUser?.uid ?? '');
      const them = count === 1 ? 'it' : 'them';
      setDone(action === 'take' ? `${label(count)} taken back.`
        : on === 'participant' ? `${label(count)} added. The player can use ${them} now.`
        : `${label(count)} added. The player gets ${them} once verified.`);
      setValue('1');
      onChanged?.(signed, on);
    } catch (err) {
      console.error(err);
      setError(err instanceof RoundsError ? err.message : 'Could not change the rounds. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  };

  const button = 'flex items-center gap-1.5 px-4 py-3 rounded-xl font-black text-xs uppercase transition-colors disabled:opacity-40';

  return (
    <div className="space-y-2">
      <label htmlFor={`rounds-${uid}`} className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">Add or take back rounds</label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={`rounds-${uid}`}
          type="number"
          min={1}
          max={MAX_ROUNDS_AT_ONCE}
          step={1}
          value={value}
          disabled={busy !== null}
          onChange={(e) => { setValue(e.target.value); setDone(null); setError(null); }}
          className="w-20 bg-white border-2 border-slate-200 rounded-xl p-2.5 text-sm font-bold text-slate-900 outline-none focus:border-blue-500"
        />
        <button type="button" onClick={() => change('add')} disabled={busy !== null || count === null} className={`${button} bg-blue-600 text-white hover:bg-blue-700`}>
          {busy === 'add' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
          Add
        </button>
        <button type="button" onClick={() => change('take')} disabled={busy !== null || count === null || count > available} className={`${button} bg-rose-100 text-rose-700 hover:bg-rose-200`}>
          {busy === 'take' ? <Loader2 size={14} className="animate-spin" /> : <Minus size={14} />}
          Take back
        </button>
      </div>
      {count === null
        ? <p className="text-xs font-bold text-slate-500">Enter a number from 1 to {MAX_ROUNDS_AT_ONCE}.</p>
        : <p className="text-xs font-bold text-slate-500">{available === 0 ? 'No unused rounds to take back.' : `${label(available)} unused, so you can take back up to ${available}.`}</p>}
      {done && <p role="status" className="flex items-center gap-1 text-xs font-bold text-emerald-700"><CheckCircle size={13} /> {done}</p>}
      {error && <p role="alert" className="text-xs font-bold text-red-600">{error}</p>}
    </div>
  );
}
