import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { HeldUp, heldUpCourses } from '../../lib/heldUpRounds';
import { Course, Round } from '../../types';
import { deleteCourse, updateCourse, useCourses } from '../../lib/courses';
import { sumPars, validatePars } from '../../lib/lobbyScoring';
import { ParEditor } from '../lobby/ParEditor';
import { AddCourseForm, UncheckedBadge } from '../lobby/CoursePanels';
import { CheckCircle, ClipboardList, Flag, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { CourseTees, TEE_KEYS, TEE_LABEL, TeeKey, eventReadiness, teePars, validateTee } from '../../lib/tees';
import { isValidPostcode, normalisePostcode } from '../../lib/profile';
import { geocodePostcode } from '../../lib/geocode';
import { TeeDraft, TeeEditor, draftToTee, isBlankDraft, teeDraft, withMapStrokeIndex } from './TeeEditor';
import { loadCourseHoles } from '../../lib/courseHoles';

// Admin > Courses: the Course List. Players' Unchecked Courses come first;
// checking one confirms its pars. For the Event Week a course also needs its
// Tees (stroke index, slope, course rating): a round gets points once the Tee
// it was played from is complete. Courses holding up rounds come first, and
// what a player copied from their scorecard is there to check and save.
// Lobbies keep a copy of the pars they were given, so editing or deleting a
// course never changes a round already set up.
export function AdminCourses() {
  const { courses, byId, loading } = useCourses();
  const [rounds, setRounds] = useState<Round[]>([]);
  useEffect(() => onSnapshot(collection(db, 'rounds'),
    (snap) => setRounds(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Round))), () => {}), []);
  const held = useMemo(() => heldUpCourses(rounds, byId), [rounds, courses]);
  const played = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rounds) counts.set(r.courseId, (counts.get(r.courseId) ?? 0) + 1);
    return counts;
  }, [rounds]);
  const card = (c: Course) => <CourseCard key={c.id} course={c} held={held.get(c.id)} played={played.get(c.id) ?? 0} rounds={rounds} />;
  const urgent = courses.filter((c) => held.has(c.id)).sort((a, b) => held.get(b.id)!.rounds - held.get(a.id)!.rounds);
  const [adding, setAdding] = useState(false);
  const unseen = courses.filter((c) => c.checked && c.checkedBy === 'api' && !held.has(c.id));
  const seen = (c: Course) => c.checkedBy !== 'api';
  const unchecked = courses.filter((c) => !c.checked && !held.has(c.id));
  const needsTees = courses.filter((c) => c.checked && seen(c) && !eventReadiness(c).ready && !held.has(c.id));
  const ready = courses.filter((c) => seen(c) && eventReadiness(c).ready);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl font-black text-slate-900 tracking-tighter flex items-center gap-2"><Flag className="text-emerald-600" /> COURSES</h2>
          <p className="text-sm text-slate-500 font-medium">
            Every round is scored from here. Enter both sets of tees from the club's scorecard, and check the courses players add.
          </p>
          <ApiUsage />
        </div>
        {!adding && (
          <button onClick={() => setAdding(true)} className="shrink-0 flex items-center gap-1.5 bg-emerald-600 text-white px-4 py-2.5 rounded-xl font-black text-xs uppercase hover:bg-emerald-700">
            <Plus size={14} /> Add course
          </button>
        )}
      </div>

      {adding && <AddCourseForm defaultHoles={18} onCancel={() => setAdding(false)} onAdded={() => setAdding(false)} />}
      {loading && <p className="text-sm font-bold text-slate-400">Loading...</p>}

      {urgent.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-black text-rose-700">Holding up rounds: check these first ({urgent.length})</h3>
          {urgent.map(card)}
        </section>
      )}
      {unchecked.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-black text-amber-700 uppercase tracking-widest">Waiting to be checked ({unchecked.length})</h3>
          {unchecked.map(card)}
        </section>
      )}
      {unseen.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-black text-blue-700">From the course API, not looked at yet ({unseen.length})</h3>
          <p className="text-sm font-medium text-slate-500">Rounds here already get points. Compare the numbers with a real scorecard when you can.</p>
          {unseen.map(card)}
        </section>
      )}
      {needsTees.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-black text-orange-600 uppercase tracking-widest">Checked, needs tee details ({needsTees.length})</h3>
          {needsTees.map(card)}
        </section>
      )}
      <section className="space-y-2">
        <h3 className="text-xs font-black text-emerald-700 uppercase tracking-widest">Ready for the Event Week ({ready.length})</h3>
        {!loading && ready.length === 0 && <p className="text-sm font-bold text-slate-400">None yet.</p>}
        {ready.map(card)}
      </section>
    </div>
  );
}

// Requests to the course API this month (api/_lib/courseLookup.ts).
function ApiUsage() {
  const [usage, setUsage] = useState<{ used: number; remaining: number; resetAt?: number | null } | null>(null);
  useEffect(() => onSnapshot(doc(db, 'courseApi', 'usage'), (snap) => {
    const d = snap.data();
    setUsage(d ? { used: d.used ?? 0, remaining: d.remaining ?? 0, resetAt: d.resetAt } : null);
  }, () => setUsage(null)), []);
  if (!usage) return null;
  const renewed = !!usage.resetAt && usage.resetAt <= Date.now();
  return (
    <p className="text-sm text-slate-500 font-medium">
      {renewed ? 'Course API: a new month of lookups has started.' : `Course API: ${usage.used} requests used this month, ${usage.remaining} left`}
      {!renewed && usage.resetAt && `, more from ${new Date(usage.resetAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`}
      {!renewed && '.'}
    </p>
  );
}

function CourseCard({ course, held, played, rounds }: { course: Course; held?: HeldUp; played: number; rounds: Round[] }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(course.name);
  const [holes, setHoles] = useState<9 | 18>(course.holes);
  const [pars, setPars] = useState<number[]>(() => [...course.pars, ...Array(18 - course.pars.length).fill(4)]);
  const [postcode, setPostcode] = useState(course.postcode || '');
  const [tees, setTees] = useState<Record<TeeKey, TeeDraft>>(() => ({
    men: teeDraft(course.tees?.men, pars),
    women: teeDraft(course.tees?.women, pars),
  }));
  // A player's figures, where the Tee has none saved yet.
  const suggested = TEE_KEYS.filter((key) => course.suggestedTees?.[key] && validateTee(course.tees?.[key], course) !== null);
  const useSuggested = () => {
    setTees((prev) => {
      const next = { ...prev };
      for (const key of suggested) next[key] = teeDraft(course.suggestedTees![key], pars);
      return next;
    });
    setEditing(true);
  };
  const api = course.checked ? undefined : course.apiVersion;
  const useApi = () => {
    setPars([...api!.pars]);
    setTees({ men: teeDraft(api!.tees.men, api!.pars), women: teeDraft(api!.tees.women, api!.pars) });
    setEditing(true);
  };
  const fromApi = course.checked && course.checkedBy === 'api';
  const cardPhoto = fromApi ? rounds.find((r) => r.courseId === course.id && r.cardPhotoUrl)?.cardPhotoUrl : undefined;
  const [busy, setBusy] = useState(false);
  const readiness = eventReadiness(course);
  const [error, setError] = useState<string | null>(null);

  // The map's stroke index, where it has one, saves typing 18 numbers.
  useEffect(() => {
    if (!editing) return;
    let live = true;
    loadCourseHoles().then((all) => {
      const known = all.find((h) => h.id === course.id);
      if (!live || !known) return;
      setTees((prev) => ({ men: withMapStrokeIndex(prev.men, known.menSi), women: withMapStrokeIndex(prev.women, known.womenSi) }));
    }).catch(() => {}); // it can still be typed
    return () => { live = false; };
  }, [editing, course.id]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
  };

  const save = () => {
    const coursePars = pars.slice(0, holes);
    const parError = validatePars(coursePars, holes);
    if (parError) { setError(parError); return; }
    if (name.trim().length < 3) { setError('Course name must be at least 3 characters.'); return; }
    if (postcode.trim() && !isValidPostcode(postcode)) { setError('That postcode does not look right.'); return; }

    // Tees only for 18 holes: the Event Week plays nothing shorter. A tee
    // left blank is simply not saved; a half-filled one is an error.
    const savedTees: CourseTees = {};
    if (holes === 18) {
      for (const key of TEE_KEYS) {
        if (isBlankDraft(tees[key])) continue;
        const tee = draftToTee(tees[key], holes);
        const teeError = validateTee(tee, { holes, pars: coursePars });
        if (teeError) { setError(`${TEE_LABEL[key]}: ${teeError}`); return; }
        savedTees[key] = tee;
      }
    }

    // Saving an admin's edit also checks the course.
    run(async () => {
      const cleanPostcode = postcode.trim() ? normalisePostcode(postcode) : '';
      const needsPoint = cleanPostcode && (cleanPostcode !== course.postcode || course.lat === undefined);
      const point = needsPoint ? await geocodePostcode(cleanPostcode) : null;
      await updateCourse(course.id, {
        name: name.trim(),
        holes,
        pars: coursePars,
        checked: true,
        postcode: cleanPostcode || null,
        tees: Object.keys(savedTees).length ? savedTees : null,
        ...(suggested.length ? { suggestedTees: null } : {}), // checked now, or typed over
        ...(point ? { lat: point.lat, lng: point.lng } : {}),
      });
      setEditing(false);
    });
  };

  return (
    <div className="bg-white border-2 border-slate-100 rounded-2xl p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-black text-slate-800 flex items-center gap-1.5 min-w-0">
            <span className="truncate">{course.name}</span>
            {!course.checked && <UncheckedBadge />}
            {readiness.ready && (
              <span className="shrink-0 text-[9px] font-black uppercase tracking-widest bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded">Event ready</span>
            )}
          </div>
          <div className="text-[10px] font-bold text-slate-400 uppercase">
            {course.holes} holes · par {sumPars(course.pars)} · {course.source === 'api' ? 'from the course API' : `${course.source === 'map' ? 'from the map' : 'typed in'} by ${course.addedByName}`}
            {course.postcode && ` · ${course.postcode}`}
            {course.lat === undefined && ' · no location (add a postcode)'}
          </div>
          <div className="text-[10px] font-mono text-slate-400 truncate">{course.pars.join(' ')}</div>
          {TEE_KEYS.map((key) => {
            const tee = course.tees?.[key];
            return tee ? (
              <div key={key} className="text-[10px] font-bold text-slate-500">
                {TEE_LABEL[key]}: slope {tee.slope} · rating {tee.courseRating} · par {teePars(course, key).reduce((a, b) => a + b, 0)}
              </div>
            ) : null;
          })}
          {!readiness.ready && (
            <div className="text-[10px] font-bold text-orange-600">Before the Event Week: {readiness.missing.join(', ')}</div>
          )}
        </div>
        <div className="flex gap-1.5 shrink-0">
          {!course.checked && !editing && (
            <button onClick={() => run(() => updateCourse(course.id, { checked: true }))} disabled={busy} title="Pars are right"
              className="flex items-center gap-1 bg-emerald-600 text-white px-2.5 py-1.5 rounded-lg font-black text-[10px] uppercase hover:bg-emerald-700 disabled:opacity-50">
              <CheckCircle size={12} /> Check
            </button>
          )}
          <button onClick={() => setEditing((v) => !v)} title="Edit" className="bg-slate-100 text-slate-600 p-1.5 rounded-lg hover:bg-slate-200"><Pencil size={14} /></button>
          <button
            onClick={() => { if (confirm(`Delete ${course.name} from the Course List?`)) run(async () => { await deleteCourse(course.id); }); }}
            disabled={busy || played > 0}
            title={played > 0 ? `Can't be deleted: ${played} round${played === 1 ? ' was' : 's were'} played here` : 'Delete'} className="bg-rose-50 text-rose-600 p-1.5 rounded-lg hover:bg-rose-100 disabled:opacity-50">
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {held && (
        <p className="text-sm font-bold text-rose-800 bg-rose-50 rounded-xl px-3 py-2">
          {held.rounds} round{held.rounds === 1 ? '' : 's'} can't get points until {course.checked ? '' : 'the pars are checked and '}the details for the {held.tees.map((t) => TEE_LABEL[t].toLowerCase()).join(' and ')} are filled in.
        </p>
      )}
      {fromApi && !editing && (
        <div className="bg-blue-50 rounded-xl px-3 py-2.5 flex flex-wrap items-center gap-3 text-sm font-bold text-blue-900">
          <span>Checked by the course API only.</span>
          {cardPhoto && <a href={cardPhoto} target="_blank" rel="noreferrer" className="underline">See a player's card photo</a>}
          <button type="button" onClick={() => run(() => updateCourse(course.id, { checked: true }))} disabled={busy}
            className="flex items-center gap-1.5 bg-blue-600 text-white px-3 py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50">
            <CheckCircle size={14} /> Looks right
          </button>
        </div>
      )}
      {api && !editing && (
        <div className="bg-amber-50 rounded-xl px-3 py-2.5 space-y-2 text-sm font-bold text-amber-950">
          <p>The course API doesn't agree with this course. Compare both with a real scorecard.</p>
          <div className="overflow-x-auto">
            <table className="text-center tabular-nums">
              <thead><tr><th className="text-left pr-3">Hole</th>{api.pars.map((_, i) => <th key={i} className="px-1.5 font-medium">{i + 1}</th>)}<th className="pl-3">Par</th></tr></thead>
              <tbody>
                {([['Here', course.pars], ['Course API', api.pars]] as const).map(([who, values]) => (
                  <tr key={who}>
                    <th className="text-left pr-3 whitespace-nowrap">{who}</th>
                    {values.map((p, i) => <td key={i} className={`px-1.5 ${course.pars[i] !== api.pars[i] ? 'bg-amber-300 rounded' : 'font-medium'}`}>{p}</td>)}
                    <td className="pl-3">{sumPars([...values])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" onClick={useApi} className="flex items-center gap-1.5 bg-amber-900 text-white px-3 py-2 rounded-lg hover:bg-amber-950">
            <ClipboardList size={14} /> Fill in the API's version to check
          </button>
        </div>
      )}
      {suggested.length > 0 && !editing && (
        <div className="bg-blue-50 rounded-xl px-3 py-2.5 space-y-2 text-sm font-bold text-blue-900">
          {suggested.map((key) => {
            const s = course.suggestedTees![key]!;
            const cardUrl = rounds.find((r) => r.id === s.roundId)?.cardPhotoUrl;
            return (
              <p key={key}>
                A player copied {TEE_LABEL[key].toLowerCase()} from their scorecard: slope {s.slope}, course rating {s.courseRating}, and every stroke index.{' '}
                {cardUrl && <a href={cardUrl} target="_blank" rel="noreferrer" className="underline">See their card photo</a>}
              </p>
            );
          })}
          <button type="button" onClick={useSuggested} className="flex items-center gap-1.5 bg-blue-600 text-white px-3 py-2 rounded-lg text-sm font-bold hover:bg-blue-700">
            <ClipboardList size={14} /> Fill these in to check
          </button>
        </div>
      )}

      {editing && (
        <div className="space-y-3 border-t-2 border-slate-50 pt-3">
          <input value={name} onChange={(e) => setName(e.target.value)}
            className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl p-2.5 text-sm font-bold text-slate-800 focus:border-emerald-400 outline-none" />
          <div className="grid grid-cols-2 gap-2">
            {([9, 18] as const).map((h) => (
              <button key={h} type="button" onClick={() => setHoles(h)}
                className={`p-2 rounded-xl font-black text-xs border-2 ${holes === h ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-slate-50 border-slate-100 text-slate-600'}`}>
                {h} holes
              </button>
            ))}
          </div>
          <input value={postcode} onChange={(e) => setPostcode(e.target.value)} maxLength={12} placeholder="Club postcode, e.g. B76 9PR"
            className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl p-2.5 text-sm font-bold text-slate-800 focus:border-emerald-400 outline-none uppercase" />
          <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{holes === 18 ? "Men's pars" : 'Pars'}</div>
          <ParEditor holes={holes} value={pars.slice(0, holes)} onChange={(next) => setPars((prev) => [...next, ...prev.slice(next.length)])} />
          {holes === 18 ? (
            TEE_KEYS.map((key) => (
              <TeeEditor
                key={key}
                teeKey={key}
                draft={tees[key]}
                coursePars={pars.slice(0, 18)}
                onChange={(next) => setTees((prev) => ({ ...prev, [key]: next }))}
              />
            ))
          ) : (
            <p className="text-xs font-bold text-orange-600">The Event Week is played over 18 holes, so a 9-hole course can't be used for it.</p>
          )}
          <button onClick={save} disabled={busy}
            className="w-full flex items-center justify-center gap-2 bg-slate-900 text-white p-3 rounded-xl font-black text-xs uppercase hover:bg-slate-800 disabled:opacity-50">
            {busy && <Loader2 size={14} className="animate-spin" />} Save and mark checked
          </button>
        </div>
      )}
      {error && <p className="text-xs font-bold text-rose-600">{error}</p>}
    </div>
  );
}
