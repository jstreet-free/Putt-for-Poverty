import { MAX_PAR, MIN_PAR } from '../../lib/lobbyScoring';
import { Minus, Plus } from 'lucide-react';

// Par for each hole, as a grid of steppers. Controlled: the parent owns the
// array. Used when adding or editing a course in the Course List.
export function ParEditor({ holes, value, onChange }: {
  holes: 9 | 18;
  value: number[];
  onChange: (pars: number[]) => void;
}) {
  const total = value.reduce((sum, p) => sum + p, 0);
  const setHole = (index: number, next: number) => {
    const clamped = Math.min(MAX_PAR, Math.max(MIN_PAR, next));
    onChange(value.map((p, i) => (i === index ? clamped : p)));
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        {value.map((par, index) => (
          <div key={index} className="bg-white border-2 border-slate-100 rounded-xl p-2 text-center space-y-1">
            <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Hole {index + 1}</div>
            <div className="flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={() => setHole(index, par - 1)}
                disabled={par <= MIN_PAR}
                className="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center hover:bg-slate-200 disabled:opacity-30"
              >
                <Minus size={12} />
              </button>
              <span className="text-lg font-black text-slate-900">{par}</span>
              <button
                type="button"
                onClick={() => setHole(index, par + 1)}
                disabled={par >= MAX_PAR}
                className="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center hover:bg-slate-200 disabled:opacity-30"
              >
                <Plus size={12} />
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="text-xs font-bold text-slate-500 text-center">
        {holes}-hole course · par {total}
      </div>
    </div>
  );
}
