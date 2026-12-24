import { useEffect, useState } from 'react';
import { Course } from '../../types';
import { deleteCourse, updateCourse, useCourses } from '../../lib/courses';
import { sumPars, validatePars } from '../../lib/lobbyScoring';
import { ParEditor } from '../lobby/ParEditor';
import { AddCourseForm, UncheckedBadge } from '../lobby/CoursePanels';
import { CheckCircle, Flag, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { CourseTees, TEE_KEYS, TEE_LABEL, TeeKey, eventReadiness, teePars, validateTee } from '../../lib/tees';
import { isValidPostcode, normalisePostcode } from '../../lib/profile';
import { geocodePostcode } from '../../lib/geocode';
import { TeeDraft, TeeEditor, draftToTee, isBlankDraft, teeDraft, withMapStrokeIndex } from './TeeEditor';
import { loadCourseHoles } from '../../lib/courseHoles';

// Admin > Courses: the Course List. Players' Unchecked Courses come first;
// checking one confirms its pars. For the Event Week a course also needs both
// Tees (stroke index, slope, course rating) before rounds on it get points.
// Lobbies keep a copy of the pars they were given, so editing or deleting a
// course never changes a round already set up.
export function AdminCourses() {
  const { courses, loading } = useCourses();
  const [adding, setAdding] = useState(false);
  const unchecked = courses.filter((c) => !c.checked);
  const needsTees = courses.filter((c) => c.checked && !eventReadiness(c).ready);
  const ready = courses.filter((c) => eventReadiness(c).ready);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl font-black text-slate-900 tracking-tighter flex items-center gap-2"><Flag className="text-emerald-600" /> COURSES</h2>
          <p className="text-sm text-slate-500 font-medium">
            Every round is scored from here. Enter both sets of tees from the club's scorecard, and check the courses players add.
          </p>
        </div>
        {!adding && (
          <button onClick={() => setAdding(true)} className="shrink-0 flex items-center gap-1.5 bg-emerald-600 text-white px-4 py-2.5 rounded-xl font-black text-xs uppercase hover:bg-emerald-700">
            <Plus size={14} /> Add course
          </button>
        )}
      </div>

      {adding && <AddCourseForm defaultHoles={18} onCancel={() => setAdding(false)} onAdded={() => setAdding(false)} />}
      {loading && <p className="text-sm font-bold text-slate-400">Loading...</p>}

      {unchecked.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-black text-amber-700 uppercase tracking-widest">Waiting to be checked ({unchecked.length})</h3>
          {unchecked.map((c) => <CourseCard key={c.id} course={c} />)}
        </section>
      )}
      {needsTees.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-black text-orange-600 uppercase tracking-widest">Checked, needs tee details ({needsTees.length})</h3>
          {needsTees.map((c) => <CourseCard key={c.id} course={c} />)}
        </section>
      )}
      <section className="space-y-2">
        <h3 className="text-xs font-black text-emerald-700 uppercase tracking-widest">Ready for the Event Week ({ready.length})</h3>
        {!loading && ready.length === 0 && <p className="text-sm font-bold text-slate-400">None yet.</p>}
        {ready.map((c) => <CourseCard key={c.id} course={c} />)}
      </section>
    </div>
  );
}

function CourseCard({ course }: { course: Course }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(course.name);
  const [holes, setHoles] = useState<9 | 18>(course.holes);
  const [pars, setPars] = useState<number[]>(() => [...course.pars, ...Array(18 - course.pars.length).fill(4)]);
  const [postcode, setPostcode] = useState(course.postcode || '');
  const [tees, setTees] = useState<Record<TeeKey, TeeDraft>>(() => ({
    men: teeDraft(course.tees?.men, pars),
    women: teeDraft(course.tees?.women, pars),
  }));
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
            {course.holes} holes · par {sumPars(course.pars)} · {course.source === 'map' ? 'from the map' : 'typed in'} by {course.addedByName}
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
          {!course.checked && (
            <button onClick={() => run(() => updateCourse(course.id, { checked: true }))} disabled={busy} title="Pars are right"
              className="flex items-center gap-1 bg-emerald-600 text-white px-2.5 py-1.5 rounded-lg font-black text-[10px] uppercase hover:bg-emerald-700 disabled:opacity-50">
              <CheckCircle size={12} /> Check
            </button>
          )}
          <button onClick={() => setEditing((v) => !v)} title="Edit" className="bg-slate-100 text-slate-600 p-1.5 rounded-lg hover:bg-slate-200"><Pencil size={14} /></button>
          <button
            onClick={() => { if (confirm(`Delete ${course.name} from the Course List? Lobbies already using it keep their par.`)) run(() => deleteCourse(course.id)); }}
            disabled={busy} title="Delete" className="bg-rose-50 text-rose-600 p-1.5 rounded-lg hover:bg-rose-100 disabled:opacity-50">
            <Trash2 size={14} />
          </button>
        </div>
      </div>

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
