import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Camera, CheckCircle, Loader2, Send, Smartphone } from 'lucide-react';
import { EventSettings, Round } from '../../types';
import { useCourses, useTeeLookup } from '../../lib/courses';
import { CoursePicker, UncheckedBadge } from '../lobby/CoursePanels';
import { HoleByHole } from './HoleByHole';
import { HoleEntry, PICKED_UP, RoundDraft, detailsAsTee, emptyHoles, strokesOf } from '../../lib/draft';
import { useRoundDraft } from '../../lib/roundDraft';
import { MAX_HOLE_STROKES, eventWindow, submissionWindowError, validateMarkerName, validateStrokes } from '../../lib/roundRules';
import { loadCourseHoles } from '../../lib/courseHoles';
import { isValidCdhNumber } from '../../lib/profile';
import { scoreRound } from '../../lib/eventScoring';
import { MAX_SLOPE, MIN_SLOPE, TEE_LABEL, TeeData, sum, teeForGender, teePars, validateTee } from '../../lib/tees';
import { formatDay } from '../../lib/roundsMap';
import { localDay, resubmitRound, submitRound, todayLocal, uploadRoundImage, useMyCheckIns } from '../../lib/roundsService';

// Sending a round, one short step at a time. What's typed is saved as it goes
// (lib/roundDraft.ts), so it can start on the first tee and finish at home.
// With `fixing`, the same steps correct a round an admin sent back.

type StepId = 'course' | 'scores' | 'details' | 'proof' | 'send';
const TITLES: Record<StepId, string> = {
  course: 'Where and when', scores: 'Your scores', details: 'About the course', proof: 'Your card', send: 'Check and send',
};

const field = 'w-full bg-slate-50 border-2 border-slate-200 rounded-xl p-3 text-base font-bold text-slate-900 focus:border-emerald-500 outline-none';
const labelText = 'text-sm font-bold text-slate-700';

export function RoundForm({ uid, userDoc, settings, credits, fixing = null, onClose, onSent }: {
  uid: string;
  userDoc: any;
  settings: EventSettings;
  credits: number;
  fixing?: Round | null;
  onClose: () => void;
  onSent: (result: { roundId: string; points: number | null }) => void;
}) {
  const week = eventWindow(settings)!;
  const today = todayLocal();
  const lastDay = today < week.endDay ? today : week.endDay;
  const { draft, ready, update, start, clear } = useRoundDraft(uid, fixing);
  useEffect(() => { if (ready && !draft) start(lastDay); }, [ready, draft, start, lastDay]);

  if (!ready || !draft) {
    return <div className="bg-white border-2 border-emerald-100 rounded-[2rem] p-10 flex justify-center"><Loader2 className="animate-spin text-emerald-600" aria-label="Loading your round" /></div>;
  }
  return <Steps {...{ uid, userDoc, settings, credits, fixing, onClose, onSent, draft, update, week, lastDay }} startAgain={() => start(lastDay)} onDone={clear} />;
}

function Steps({ uid, userDoc, settings, credits, fixing, onClose, onSent, draft, update, startAgain, onDone, week, lastDay }: {
  uid: string; userDoc: any; settings: EventSettings; credits: number; fixing: Round | null;
  onClose: () => void; onSent: (result: { roundId: string; points: number | null }) => void;
  draft: RoundDraft; update: (changes: Partial<RoundDraft>) => void; startAgain: () => void; onDone: () => void;
  week: { startDay: string; endDay: string; deadline: number }; lastDay: string;
}) {
  const { byId, loading: coursesLoading } = useCourses();
  const checkIns = useMyCheckIns(uid);
  const tee = fixing?.tee ?? teeForGender(userDoc?.gender)!;
  const course = draft.courseId ? byId.get(draft.courseId) : undefined;
  const pars = course ? teePars(course, tee) : null;
  const handicap = fixing?.handicapOverride ?? fixing?.handicapIndex ?? userDoc?.handicap ?? 0;
  const needsDetails = !!course && validateTee(course.tees?.[tee], course) !== null && !course.suggestedTees?.[tee];
  const lookup = useTeeLookup(course, tee);

  const steps: StepId[] = ['course', 'scores', ...(needsDetails ? ['details' as const] : []), 'proof', 'send'];
  const at = Math.min(draft.step, steps.length - 1);
  const step = steps[at];
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showPars, setShowPars] = useState(false);
  // Photos not uploaded yet (no signal when they were taken).
  const [files, setFiles] = useState<{ card: File | null; igolf: File | null }>({ card: null, igolf: null });
  const [uploading, setUploading] = useState<{ card: boolean; igolf: boolean }>({ card: false, igolf: false });

  const strokes = strokesOf(draft.strokes);
  const details = course && needsDetails ? detailsAsTee(draft.details, pars!) : null;

  // Points as they stand. From the player's own scorecard details they're a
  // guide until an admin has checked the course.
  const score = useMemo(() => {
    if (!course || validateStrokes(strokes)) return null;
    const suggested = details ?? course.suggestedTees?.[tee];
    const saved = scoreRound({ strokes, handicapIndex: handicap, course, tee });
    if (saved) return { ...saved, guide: false };
    const usable = validateTee(course.tees?.[tee], course) === null ? course.tees : suggested && { [tee]: suggested };
    const guess = usable && scoreRound({ strokes, handicapIndex: handicap, course: { ...course, checked: true, tees: usable }, tee });
    return guess ? { ...guess, guide: true } : null;
  }, [course, draft.strokes, draft.details, tee, handicap]);

  const freeCheckIns = checkIns.filter((c) => localDay(c.at) === draft.datePlayed && (!c.roundId || c.roundId === fixing?.id));
  const checkInId = draft.checkInId ?? freeCheckIns[0]?.id ?? '';

  // Uploading straight away means only a few numbers are left to send.
  const pickPhoto = async (kind: 'card' | 'igolf', file: File | null) => {
    if (!file) return;
    setError(null);
    setFiles((f) => ({ ...f, [kind]: file }));
    setUploading((u) => ({ ...u, [kind]: true }));
    try {
      const url = await uploadRoundImage(uid, kind, file);
      update(kind === 'card' ? { cardPhotoUrl: url } : { igolfScreenshotUrl: url });
      setFiles((f) => (f[kind] === file ? { ...f, [kind]: null } : f));
    } catch (err) {
      if (!file.type.startsWith('image/')) {
        setFiles((f) => ({ ...f, [kind]: null }));
        setError((err as Error).message);
      } // otherwise it's tried again when the round is sent
    } finally {
      setUploading((u) => ({ ...u, [kind]: false }));
    }
  };

  const problemIn = (id: StepId): string | null => {
    if (id === 'course') {
      if (!draft.courseId || (!course && !coursesLoading)) return 'Choose the course you played.';
      if (fixing && draft.datePlayed === fixing.datePlayed) return null;
      return submissionWindowError(settings, draft.datePlayed, fixing ? Math.min(Date.now(), week.deadline) : Date.now());
    }
    if (id === 'scores') return validateStrokes(strokes);
    if (id === 'proof') {
      if (!draft.cardPhotoUrl && !files.card) return 'Add a photo of your signed scorecard.';
      const marker = validateMarkerName(draft.markerName);
      if (marker) return marker;
      if (draft.markerCdh.trim() && !isValidCdhNumber(draft.markerCdh)) return "The marker's CDH number doesn't look right. Leave it empty if you're not sure.";
    }
    return null;
  };

  const go = (to: number) => {
    setError(null);
    update({ step: to });
    window.scrollTo({ top: 0 });
  };
  const next = () => {
    const problem = problemIn(step);
    if (problem) setError(problem); else go(at + 1);
  };

  const send = async () => {
    setError(null);
    for (const [i, id] of steps.entries()) {
      const problem = problemIn(id);
      if (problem) { go(i); setError(problem); return; }
    }
    try {
      let { cardPhotoUrl, igolfScreenshotUrl } = draft;
      if (files.card) {
        setBusy('Uploading your card...');
        cardPhotoUrl = await uploadRoundImage(uid, 'card', files.card);
      }
      if (files.igolf) {
        setBusy('Uploading your screenshot...');
        igolfScreenshotUrl = await uploadRoundImage(uid, 'igolf', files.igolf);
      }
      setBusy('Sending...');
      const input = {
        courseId: course!.id,
        datePlayed: draft.datePlayed,
        strokes,
        cardPhotoUrl,
        markerName: draft.markerName.trim(),
        ...(draft.markerCdh.trim() ? { markerCdh: draft.markerCdh.trim() } : {}),
        ...(igolfScreenshotUrl ? { igolfScreenshotUrl } : {}),
        ...(checkInId ? { checkInId } : {}),
        ...(details ? { courseDetails: details } : {}),
      };
      const { id } = fixing
        ? await resubmitRound(fixing.id, input)
        : await submitRound({ ...input, submissionId: draft.submissionId });
      onDone();
      onSent({ roundId: id, points: score && !score.guide ? score.total : null });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const empty = emptyHoles(draft.strokes);

  return (
    <div className="bg-white border-2 border-emerald-100 rounded-[2rem] p-5 md:p-8 space-y-6 shadow-xl">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-bold text-slate-500">Step {at + 1} of {steps.length}</p>
          <button type="button" onClick={onClose} className="text-sm font-bold text-slate-600 hover:text-slate-900 underline underline-offset-2">{fixing ? 'Close' : 'Finish later'}</button>
        </div>
        <div className="flex gap-1.5" aria-hidden="true">
          {steps.map((id, i) => <span key={id} className={`h-1.5 flex-1 rounded-full ${i <= at ? 'bg-emerald-600' : 'bg-slate-200'}`} />)}
        </div>
        <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">{TITLES[step]}</h2>
        {fixing?.fix && <p className="text-sm font-bold text-violet-900 bg-violet-50 rounded-xl px-3 py-2">The organiser said: {fixing.fix.reason}</p>}
      </div>

      {step === 'course' && (
        <div className="space-y-5">
          <label className="block space-y-1">
            <span className={labelText}>Date played</span>
            <input type="date" value={draft.datePlayed} min={week.startDay} max={lastDay} onChange={(e) => update({ datePlayed: e.target.value, checkInId: null })} className={field} />
          </label>
          <div className="space-y-2">
            <span className={labelText}>Course</span>
            {course ? (
              <div className="bg-emerald-50 border-2 border-emerald-100 rounded-xl p-4 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-black text-slate-900 flex flex-wrap items-center gap-x-1.5"><span>{course.name}</span> {!course.checked && <UncheckedBadge />}</p>
                    <p className="text-sm font-medium text-slate-600">{TEE_LABEL[tee]}, par {sum(pars!)}</p>
                  </div>
                  <div className="flex shrink-0 gap-4">
                    <button type="button" aria-expanded={showPars} aria-label={showPars ? 'Hide the par of each hole' : 'View the par of each hole'} onClick={() => setShowPars(!showPars)} className="text-sm font-black text-emerald-800 underline py-2">{showPars ? 'Hide' : 'View'}</button>
                    <button type="button" onClick={() => { setShowPars(false); update({ courseId: null }); }} className="text-sm font-black text-emerald-800 underline py-2">Change</button>
                  </div>
                </div>
                {showPars && <HolePars pars={pars!} />}
              </div>
            ) : draft.courseId && coursesLoading ? (
              <p className="text-sm font-bold text-slate-500">Loading the course...</p>
            ) : (
              <CoursePicker holes={18} selectedId={null} onPick={(c) => { setError(null); update({ courseId: c.id }); }} eventWeek />
            )}
          </div>
        </div>
      )}

      {step === 'scores' && pars && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-1 bg-slate-100 rounded-xl p-1">
            {([['holes', 'Hole by hole'], ['card', 'Whole card']] as const).map(([id, text]) => (
              <button key={id} type="button" aria-pressed={draft.entry === id} onClick={() => update({ entry: id })}
                className={`py-2.5 rounded-lg text-sm font-black ${draft.entry === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}>{text}</button>
            ))}
          </div>
          {draft.entry === 'holes'
            ? <HoleByHole strokes={draft.strokes} pars={pars} points={score?.points ?? null} onChange={(s) => update({ strokes: s })} />
            : <WholeCard strokes={draft.strokes} pars={pars} onChange={(s) => update({ strokes: s })} />}
          <Totals strokes={strokes} score={score} />
        </div>
      )}

      {step === 'details' && course && lookup.looking && (
        <p role="status" className="flex items-center gap-2 text-sm font-bold text-emerald-800"><Loader2 size={16} className="animate-spin" /> Finding your course...</p>
      )}
      {step === 'details' && course && (
        <CourseDetails
          key={course.id}
          known={lookup.prefill?.tees?.[tee]}
          courseId={course.id}
          womens={tee === 'women'}
          teeName={TEE_LABEL[tee].toLowerCase()}
          pars={pars!}
          value={draft.details}
          complete={!!details}
          onChange={(d) => update({ details: d })}
        />
      )}

      {step === 'proof' && (
        <div className="space-y-5">
          <PhotoPick label="Photo of your signed scorecard" url={draft.cardPhotoUrl} file={files.card} uploading={uploading.card} onPick={(f) => pickPhoto('card', f)} />
          <label className="block space-y-1">
            <span className={labelText}>Marker's full name</span>
            <input value={draft.markerName} onChange={(e) => update({ markerName: e.target.value })} maxLength={80} placeholder="Who signed your card" autoComplete="off" className={field} />
          </label>
          <label className="block space-y-1">
            <span className={labelText}>Marker's CDH number (optional)</span>
            <input value={draft.markerCdh} onChange={(e) => update({ markerCdh: e.target.value })} maxLength={20} className={field} autoComplete="off" />
            <span className="block text-sm text-slate-500">If they're playing too, this earns them a badge.</span>
          </label>
          <PhotoPick optional label="My England Golf screenshot of this round (optional)" url={draft.igolfScreenshotUrl} file={files.igolf} uploading={uploading.igolf} onPick={(f) => pickPhoto('igolf', f)} />
          <div className="space-y-1">
            <label htmlFor="round-checkin" className={labelText}>Check-in</label>
            {freeCheckIns.length === 0 ? (
              <p className="text-sm text-slate-500">You didn't check in that day. That's fine, checking your round may just take a little longer.</p>
            ) : (
              <select id="round-checkin" value={checkInId} onChange={(e) => update({ checkInId: e.target.value })} className={field}>
                {freeCheckIns.map((c) => <option key={c.id} value={c.id}>Checked in at {new Date(c.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</option>)}
                <option value="">Don't use a check-in</option>
              </select>
            )}
          </div>
        </div>
      )}

      {step === 'send' && course && (
        <div className="space-y-4">
          <dl className="divide-y divide-slate-100 border-2 border-slate-100 rounded-2xl px-4">
            <Fact label="Course" value={course.name} />
            <Fact label="Date" value={formatDay(draft.datePlayed)} />
            <Fact label="Strokes" value={String(sum(strokes.map((s) => s ?? 0)))} />
            <Fact label="Points" value={score ? `${score.total}${score.guide ? ', once the course is checked' : ''}` : 'Once the course is checked'} strong />
            <Fact label="Marker" value={draft.markerName} />
          </dl>
          {empty.length > 0 && (
            <p className="text-sm font-bold text-amber-900 bg-amber-50 rounded-xl px-3 py-2">
              Hole{empty.length === 1 ? '' : 's'} {empty.join(', ')} {empty.length === 1 ? 'is' : 'are'} empty and will count as picked up, 0 points.
            </p>
          )}
          {!fixing && credits < 1 ? (
            <div className="text-sm font-bold text-orange-900 bg-orange-50 rounded-xl p-4 space-y-3">
              <p>You need a round on your account to send this one. It's saved, so buy a round and come straight back.</p>
              <Link to="/register#buy-rounds" className="inline-block bg-orange-500 text-white px-5 py-3 rounded-xl font-black hover:bg-orange-600">Buy a round</Link>
            </div>
          ) : (
            <p className="text-sm text-slate-600">{fixing ? "Sending it back doesn't use a credit." : 'Sending uses 1 credit. An organiser checks it, and then you find out who you passed.'}</p>
          )}
        </div>
      )}

      {error && <p role="alert" className="text-sm font-bold text-rose-800 bg-rose-50 rounded-xl px-3 py-2">{error}</p>}

      <div className="flex gap-3">
        {at > 0 && (
          <button type="button" onClick={() => go(at - 1)} disabled={!!busy} className="px-5 py-4 rounded-2xl bg-slate-100 text-slate-700 font-black flex items-center gap-2 hover:bg-slate-200 disabled:opacity-50"><ArrowLeft size={18} /> Back</button>
        )}
        {step === 'send' ? (
          <button type="button" onClick={send} disabled={!!busy || uploading.card || uploading.igolf || (!fixing && credits < 1)}
            className="flex-1 flex items-center justify-center gap-2 bg-emerald-600 text-white px-3 py-4 rounded-2xl font-black sm:text-lg hover:bg-emerald-700 disabled:opacity-50">
            {busy ? <Loader2 size={18} className="shrink-0 animate-spin" /> : <Send size={18} className="shrink-0" />} {busy ?? (fixing ? 'Send it back' : 'Send my round')}
          </button>
        ) : (
          <button type="button" onClick={next} className="flex-1 flex items-center justify-center gap-2 bg-slate-900 text-white py-4 rounded-2xl font-black text-lg hover:bg-emerald-700">
            {step === 'details' && !details ? 'Skip this' : 'Next'} <ArrowRight size={18} />
          </button>
        )}
      </div>

      <p className="text-sm text-slate-500 flex items-start gap-1.5">
        <Smartphone size={15} className="shrink-0 mt-0.5" />
        <span>
          {fixing ? 'Your changes are saved on this phone.' : 'Saved as you go, on this phone and your account.'}
          {!fixing && at > 0 && <> <button type="button" className="underline font-bold" onClick={() => { if (window.confirm('Clear this round and start again?')) { setFiles({ card: null, igolf: null }); startAgain(); } }}>Start again</button></>}
        </span>
      </p>
    </div>
  );
}

// The par of each hole, laid out like a scorecard's two nines.
function HolePars({ pars }: { pars: number[] }) {
  return (
    <div className="space-y-3">
      {[0, 9].map((from) => (
        <div key={from} className="space-y-1">
          <p className="text-sm font-bold text-slate-600">{from ? 'Back nine' : 'Front nine'}, par {sum(pars.slice(from, from + 9))}</p>
          <ol className="grid grid-cols-9 gap-1 text-center tabular-nums">
            {pars.slice(from, from + 9).map((par, i) => (
              <li key={i} className="bg-white rounded-lg py-1.5">
                <span className="sr-only">Hole {from + i + 1}, par {par}</span>
                <span aria-hidden="true" className="block text-xs font-medium text-slate-500">{from + i + 1}</span>
                <span aria-hidden="true" className="block text-lg leading-tight font-black text-slate-900">{par}</span>
              </li>
            ))}
          </ol>
        </div>
      ))}
      <p className="text-xs text-slate-500">Hole number on top, par below.</p>
    </div>
  );
}

function Fact({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="py-3 flex items-baseline justify-between gap-4">
      <dt className="text-sm font-medium text-slate-500">{label}</dt>
      <dd className={`text-right font-black ${strong ? 'text-emerald-700 text-lg' : 'text-slate-900'}`}>{value}</dd>
    </div>
  );
}

function Totals({ strokes, score }: { strokes: (number | null)[]; score: { total: number; guide: boolean } | null }) {
  const add = (list: (number | null)[]) => list.reduce<number>((t, s) => t + (s ?? 0), 0);
  return (
    <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm font-bold text-slate-600 tabular-nums">
      <span>Out {add(strokes.slice(0, 9))}</span>
      <span>In {add(strokes.slice(9))}</span>
      <span>Total {add(strokes)}</span>
      {score && <span className="text-emerald-700 font-black text-lg">{score.total} points{score.guide ? ' (a guide)' : ''}</span>}
    </div>
  );
}

function WholeCard({ strokes, pars, onChange }: { strokes: HoleEntry[]; pars: number[]; onChange: (s: HoleEntry[]) => void }) {
  const set = (i: number, text: string) => {
    const n = text.replace(/\D/g, '').slice(0, 2);
    onChange(strokes.map((s, j) => (j === i ? (n === '0' ? '' : n) : s)));
  };
  const wrong = strokes.some((s) => s !== '' && s !== PICKED_UP && Number(s) > MAX_HOLE_STROKES);
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-600">Strokes on each hole. Leave a hole empty if you picked up.</p>
      <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-9 gap-1.5">
        {strokes.map((s, i) => (
          <label key={i} className="bg-slate-50 border-2 border-slate-200 rounded-xl p-1.5 text-center focus-within:border-emerald-500">
            <span className="block text-xs font-bold text-slate-500">{i + 1} · par {pars[i]}</span>
            <input inputMode="numeric" value={s === PICKED_UP ? '' : s} onChange={(e) => set(i, e.target.value)} aria-label={`Strokes on hole ${i + 1}`}
              className="w-full bg-transparent text-center text-xl font-black text-slate-900 outline-none tabular-nums" />
          </label>
        ))}
      </div>
      {wrong && <p className="text-sm font-bold text-rose-700">A hole can't be more than {MAX_HOLE_STROKES} strokes.</p>}
    </div>
  );
}

// The numbers printed on the scorecard that this course still needs. Never
// required: it only lets the player's points come sooner.
function CourseDetails({ known, courseId, womens, teeName, pars, value, complete, onChange }: {
  known?: TeeData; courseId: string; womens: boolean; teeName: string; pars: number[]; value: RoundDraft['details']; complete: boolean; onChange: (d: RoundDraft['details']) => void;
}) {
  const [fromMap, setFromMap] = useState(false);
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => {
    if (value.strokeIndex.some((s) => s)) return;
    let live = true;
    loadCourseHoles().then((all) => {
      const known = all.find((h) => h.id === courseId);
      const si = womens ? known?.womenSi : known?.menSi;
      if (!live || !si || latest.current.strokeIndex.some((s) => s)) return;
      setFromMap(true);
      onChange({ ...latest.current, strokeIndex: si.map(String) });
    }).catch(() => {}); // it can still be typed
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId]);

  // What the course API had, though not surely enough to use by itself.
  useEffect(() => {
    if (!known || value.slope || value.courseRating) return;
    setFromMap(true);
    onChange({ slope: String(known.slope), courseRating: String(known.courseRating), strokeIndex: known.strokeIndex.map(String) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known]);

  const problem = !complete && value.slope && value.courseRating && value.strokeIndex.every((s) => s)
    ? validateTee({ slope: Number(value.slope), courseRating: Number(value.courseRating), strokeIndex: value.strokeIndex.map(Number) }, { holes: 18, pars })
    : null;

  return (
    <div className="space-y-4">
      <p className="text-slate-600">
        We don't have the {teeName} details for this course yet. If they're on your scorecard, copy them here and your points come sooner. You can skip this.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className={labelText}>Slope</span>
          <input inputMode="numeric" value={value.slope} placeholder={`${MIN_SLOPE} to ${MAX_SLOPE}`} onChange={(e) => onChange({ ...value, slope: e.target.value.replace(/\D/g, '').slice(0, 3) })} className={field} />
        </label>
        <label className="space-y-1">
          <span className={labelText}>Course rating</span>
          <input inputMode="decimal" value={value.courseRating} placeholder="e.g. 70.4" onChange={(e) => onChange({ ...value, courseRating: e.target.value.replace(',', '.').replace(/[^\d.]/g, '').slice(0, 5) })} className={field} />
        </label>
      </div>
      <div className="space-y-2">
        <span className={labelText}>Stroke index (1 is the hardest hole)</span>
        {fromMap && <p className="text-sm text-amber-800 font-medium">Filled in for you. Please check it against your card.</p>}
        <div className="grid grid-cols-6 sm:grid-cols-9 gap-1.5">
          {value.strokeIndex.map((s, i) => (
            <label key={i} className="bg-slate-50 border-2 border-slate-200 rounded-lg p-1 text-center focus-within:border-emerald-500">
              <span className="block text-xs font-bold text-slate-500">{i + 1}</span>
              <input inputMode="numeric" value={s} aria-label={`Stroke index, hole ${i + 1}`}
                onChange={(e) => onChange({ ...value, strokeIndex: value.strokeIndex.map((x, j) => (j === i ? e.target.value.replace(/\D/g, '').slice(0, 2) : x)) })}
                className="w-full bg-transparent text-center font-black text-slate-900 outline-none tabular-nums" />
            </label>
          ))}
        </div>
      </div>
      {problem && <p className="text-sm font-bold text-amber-900 bg-amber-50 rounded-xl px-3 py-2">{problem} Fix it, or skip this step.</p>}
      {complete && <p className="text-sm font-bold text-emerald-800 flex items-center gap-1.5"><CheckCircle size={16} /> Thank you, that's everything this course needs.</p>}
    </div>
  );
}

function PhotoPick({ label, url, file, uploading, optional, onPick }: {
  label: string; url: string; file: File | null; uploading: boolean; optional?: boolean; onPick: (f: File | null) => void;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const made = URL.createObjectURL(file);
    setPreview(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  const shown = preview ?? (url || null);
  return (
    <label className={`block rounded-2xl border-2 cursor-pointer overflow-hidden focus-within:border-emerald-500 ${shown ? 'border-emerald-200 bg-emerald-50' : 'border-dashed border-slate-300 bg-slate-50 hover:border-emerald-400'}`}>
      {shown && <img src={shown} alt="" className="w-full max-h-56 object-cover" />}
      <span className="flex items-center gap-3 p-4 text-sm font-bold text-slate-700">
        {uploading ? <Loader2 size={20} className="animate-spin text-emerald-600 shrink-0" /> : shown ? <CheckCircle size={20} className="text-emerald-600 shrink-0" /> : <Camera size={20} className="shrink-0" />}
        <span>
          {uploading ? 'Uploading...' : shown ? (file ? "Saved on this page. It uploads when you send the round, so keep this page open." : `Photo added. Tap to change it.`) : label}
          {!shown && !uploading && !optional && <span className="block font-medium text-slate-500">Make sure every score and both signatures can be read.</span>}
        </span>
      </span>
      <input type="file" accept="image/*" className="sr-only" onChange={(e) => { onPick(e.target.files?.[0] || null); e.target.value = ''; }} />
    </label>
  );
}
