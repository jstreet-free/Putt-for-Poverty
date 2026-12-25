import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { HoleEntry, PICKED_UP } from '../../lib/draft';
import { MAX_HOLE_STROKES } from '../../lib/roundRules';

// One hole at a time, for scoring as you walk: a tap on the strokes saves the
// hole and moves on. `points` shows each hole's points where they're known.
export function HoleByHole({ strokes, pars, points, onChange }: {
  strokes: HoleEntry[];
  pars: number[];
  points: number[] | null;
  onChange: (strokes: HoleEntry[]) => void;
}) {
  const [hole, setHole] = useState(() => Math.max(0, strokes.findIndex((s) => s === '')));
  const advance = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(advance.current), []);
  const par = pars[hole];
  const value = strokes[hole];

  const go = (to: number) => { clearTimeout(advance.current); setHole(Math.min(17, Math.max(0, to))); };
  const enter = (entry: HoleEntry, moveOn = true) => {
    onChange(strokes.map((s, i) => (i === hole ? entry : s)));
    clearTimeout(advance.current);
    // Long enough to see the button light up.
    if (moveOn && hole < 17) advance.current = setTimeout(() => setHole(hole + 1), 260);
  };
  const names: Record<number, string> = { [par - 2]: 'Eagle', [par - 1]: 'Birdie', [par]: 'Par', [par + 1]: 'Bogey', [par + 2]: 'Double' };
  const many = value !== '' && value !== PICKED_UP && Number(value) > 9;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-9 gap-1" aria-label="Holes">
        {strokes.map((s, i) => (
          <button
            key={i}
            type="button"
            onClick={() => go(i)}
            aria-label={`Hole ${i + 1}, ${s === '' ? 'empty' : s === PICKED_UP ? 'picked up' : `${s} strokes`}`}
            aria-current={i === hole}
            className={`h-11 rounded-lg flex flex-col items-center justify-center leading-none ${
              i === hole ? 'bg-slate-900 text-white' : s === '' ? 'bg-slate-100 text-slate-500' : 'bg-emerald-100 text-emerald-900'
            }`}
          >
            <span className="text-[11px] font-medium">{i + 1}</span>
            <span className="text-sm font-black tabular-nums">{s === '' ? '·' : s === PICKED_UP ? '–' : s}</span>
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => go(hole - 1)} disabled={hole === 0} aria-label="Previous hole" className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center hover:bg-slate-200 disabled:opacity-30"><ArrowLeft size={20} /></button>
        <div className="text-center" aria-live="polite">
          <p className="text-3xl font-black text-slate-900">Hole {hole + 1}</p>
          <p className="text-sm font-bold text-slate-500">Par {par}{points && value !== '' && <span className="text-emerald-700"> · {points[hole]} point{points[hole] === 1 ? '' : 's'}</span>}</p>
        </div>
        <button type="button" onClick={() => go(hole + 1)} disabled={hole === 17} aria-label="Next hole" className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center hover:bg-slate-200 disabled:opacity-30"><ArrowRight size={20} /></button>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {Array.from({ length: 9 }, (_, i) => i + 1).map((n) => {
          const on = value === String(n);
          return (
            <button
              key={n}
              type="button"
              onClick={() => enter(String(n))}
              aria-pressed={on}
              className={`h-16 rounded-2xl border-2 flex flex-col items-center justify-center leading-tight transition-colors ${
                on ? 'bg-emerald-600 border-emerald-600 text-white' : n === par ? 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:border-emerald-400' : 'bg-white border-slate-200 text-slate-900 hover:border-emerald-300'
              }`}
            >
              <span className="text-2xl font-black tabular-nums">{n}</span>
              {(names[n] || n === 1) && <span className="text-xs font-bold">{n === 1 ? 'Hole in one' : names[n]}</span>}
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => enter(PICKED_UP)} aria-pressed={value === PICKED_UP}
          className={`h-14 rounded-2xl border-2 text-sm font-bold ${value === PICKED_UP ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-400'}`}>
          Picked up (0 points)
        </button>
        <label className={`h-14 rounded-2xl border-2 flex items-center justify-center gap-2 text-sm font-bold ${many ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-200 text-slate-700'}`}>
          10 or more
          <input
            key={hole}
            inputMode="numeric"
            defaultValue={many ? value : ''}
            aria-label={`Strokes on hole ${hole + 1}, 10 or more`}
            onChange={(e) => {
              const n = Number(e.target.value.replace(/\D/g, ''));
              if (n >= 10 && n <= MAX_HOLE_STROKES) enter(String(n), false);
            }}
            maxLength={2}
            className="w-12 h-9 rounded-lg bg-slate-100 text-slate-900 text-center text-lg font-black outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          />
        </label>
      </div>
    </div>
  );
}
