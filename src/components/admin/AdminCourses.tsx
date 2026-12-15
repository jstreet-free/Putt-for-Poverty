import { useState } from 'react';
import { Course } from '../../types';
import { deleteCourse, updateCourse, useCourses } from '../../lib/courses';
import { sumPars, validatePars } from '../../lib/lobbyScoring';
import { ParEditor } from '../lobby/ParEditor';
import { AddCourseForm, UncheckedBadge } from '../lobby/CoursePanels';
import { CheckCircle, Flag, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';

// Admin > Courses: the Course List. Players' Unchecked Courses come first;
// checking one confirms its pars. Lobbies keep a copy of the pars they were
// given, so editing or deleting a course never changes a round already set up.
export function AdminCourses() {
  const { courses, loading } = useCourses();
  const [adding, setAdding] = useState(false);
  const unchecked = courses.filter((c) => !c.checked);
  const checked = courses.filter((c) => c.checked);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl font-black text-slate-900 tracking-tighter flex items-center gap-2"><Flag className="text-emerald-600" /> COURSES</h2>
          <p className="text-sm text-slate-500 font-medium">Every par in a lobby comes from here. Check the courses players add on the day.</p>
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
      <section className="space-y-2">
        <h3 className="text-xs font-black text-slate-500 uppercase tracking-widest">Checked ({checked.length})</h3>
        {!loading && checked.length === 0 && <p className="text-sm font-bold text-slate-400">None yet.</p>}
        {checked.map((c) => <CourseCard key={c.id} course={c} />)}
      </section>
    </div>
  );
}

function CourseCard({ course }: { course: Course }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(course.name);
  const [holes, setHoles] = useState<9 | 18>(course.holes);
  const [pars, setPars] = useState<number[]>(() => [...course.pars, ...Array(18 - course.pars.length).fill(4)]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
  };

  const save = () => {
    const parError = validatePars(pars.slice(0, holes), holes);
    if (parError) { setError(parError); return; }
    if (name.trim().length < 3) { setError('Course name must be at least 3 characters.'); return; }
    // Saving an admin's edit also checks the course.
    run(async () => {
      await updateCourse(course.id, { name: name.trim(), holes, pars: pars.slice(0, holes), checked: true });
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
          </div>
          <div className="text-[10px] font-bold text-slate-400 uppercase">
            {course.holes} holes · par {sumPars(course.pars)} · {course.source === 'map' ? 'from the map' : 'typed in'} by {course.addedByName}
            {course.lat === undefined && ' · no location (won\'t show in "Near me")'}
          </div>
          <div className="text-[10px] font-mono text-slate-400 truncate">{course.pars.join(' ')}</div>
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
          <ParEditor holes={holes} value={pars.slice(0, holes)} onChange={(next) => setPars((prev) => [...next, ...prev.slice(next.length)])} />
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
