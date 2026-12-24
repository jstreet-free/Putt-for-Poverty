import { ParEditor } from '../lobby/ParEditor';
import { MAX_SLOPE, MIN_SLOPE, TeeData, TeeKey, TEE_LABEL, sum } from '../../lib/tees';

// One Tee as an admin types it in from the club's scorecard. Text fields stay
// text until saving, so a half-typed "70." doesn't jump about.
export interface TeeDraft {
  strokeIndex: string[];
  slope: string;
  courseRating: string;
  ownPars: boolean;      // this tee's pars differ from the course's
  pars: number[];
  siFromMap?: boolean;   // the stroke index was filled in from the map, untouched since
}

export function teeDraft(tee: TeeData | undefined, coursePars: number[]): TeeDraft {
  return {
    strokeIndex: Array.from({ length: 18 }, (_, i) => (tee?.strokeIndex?.[i] ? String(tee.strokeIndex[i]) : '')),
    slope: tee ? String(tee.slope) : '',
    courseRating: tee ? String(tee.courseRating) : '',
    ownPars: !!tee?.pars,
    pars: tee?.pars ? [...tee.pars] : [...coursePars],
  };
}

export function isBlankDraft(d: TeeDraft): boolean {
  return !d.slope.trim() && !d.courseRating.trim() && (d.siFromMap || d.strokeIndex.every((s) => !s.trim())) && !d.ownPars;
}

// Fills in the map's stroke index, unless there's one already.
export function withMapStrokeIndex(d: TeeDraft, si: number[] | undefined): TeeDraft {
  if (!si || d.strokeIndex.some((s) => s.trim())) return d;
  return { ...d, strokeIndex: si.map(String), siFromMap: true };
}

// What gets saved; validateTee() decides whether it's right.
export function draftToTee(d: TeeDraft, holes: number): TeeData {
  return {
    ...(d.ownPars ? { pars: d.pars.slice(0, holes) } : {}),
    strokeIndex: d.strokeIndex.slice(0, holes).map((s) => Number(s.trim())),
    slope: Number(d.slope.trim()),
    courseRating: Number(d.courseRating.trim()),
  };
}

export function TeeEditor({ teeKey, draft, coursePars, onChange }: {
  teeKey: TeeKey;
  draft: TeeDraft;
  coursePars: number[];
  onChange: (next: TeeDraft) => void;
}) {
  const setSi = (index: number, value: string) =>
    onChange({ ...draft, siFromMap: false, strokeIndex: draft.strokeIndex.map((s, i) => (i === index ? value.replace(/\D/g, '').slice(0, 2) : s)) });
  const pars = draft.ownPars ? draft.pars : coursePars;

  return (
    <div className="bg-slate-50 border-2 border-slate-100 rounded-2xl p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs font-black uppercase tracking-widest ${teeKey === 'men' ? 'text-amber-600' : 'text-rose-600'}`}>
          {TEE_LABEL[teeKey]}
        </span>
        <span className="text-[10px] font-bold text-slate-400">par {sum(pars)}</span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Slope ({MIN_SLOPE}-{MAX_SLOPE})</span>
          <input
            inputMode="numeric"
            value={draft.slope}
            onChange={(e) => onChange({ ...draft, slope: e.target.value.replace(/\D/g, '').slice(0, 3) })}
            placeholder="e.g. 128"
            className="w-full bg-white border-2 border-slate-100 rounded-xl p-2 text-sm font-bold text-slate-800 focus:border-emerald-400 outline-none"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Course rating</span>
          <input
            inputMode="decimal"
            value={draft.courseRating}
            onChange={(e) => onChange({ ...draft, courseRating: e.target.value.replace(/[^\d.]/g, '').slice(0, 5) })}
            placeholder="e.g. 70.4"
            className="w-full bg-white border-2 border-slate-100 rounded-xl p-2 text-sm font-bold text-slate-800 focus:border-emerald-400 outline-none"
          />
        </label>
      </div>

      <div className="space-y-1">
        <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Stroke index (1 = hardest hole)</span>
        {draft.siFromMap && <p className="text-[11px] font-bold text-amber-700">Filled in from the map. Check it against the scorecard. It's saved once you add the slope and course rating.</p>}
        <div className="grid grid-cols-6 sm:grid-cols-9 gap-1.5">
          {draft.strokeIndex.map((si, i) => (
            <label key={i} className="bg-white border-2 border-slate-100 rounded-lg p-1 text-center">
              <span className="block text-[9px] font-black text-slate-400">H{i + 1} · p{pars[i]}</span>
              <input
                inputMode="numeric"
                value={si}
                onChange={(e) => setSi(i, e.target.value)}
                aria-label={`Stroke index, hole ${i + 1}`}
                className="w-full text-center text-sm font-black text-slate-800 outline-none"
              />
            </label>
          ))}
        </div>
      </div>

      {teeKey === 'women' && (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
            <input
              type="checkbox"
              checked={draft.ownPars}
              onChange={(e) => onChange({ ...draft, ownPars: e.target.checked, pars: [...coursePars] })}
            />
            Women's pars differ from the men's on some holes
          </label>
          {draft.ownPars && (
            <ParEditor holes={18} value={draft.pars.slice(0, 18)} onChange={(next) => onChange({ ...draft, pars: next })} />
          )}
        </div>
      )}
    </div>
  );
}
