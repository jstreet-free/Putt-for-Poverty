import { useEffect, useMemo, useState } from 'react';
import { Course, CourseRef, Lobby, LobbyMember } from '../../types';
import { DEFAULT_PAR, sumPars } from '../../lib/lobbyScoring';
import {
  addCourse, AT_COURSE_M, distanceM, findMapCoursesNear, formatDistance, getCurrentPosition,
  CoursePrefill, lobbyCourse, lookupCourse, MapCourse, mapCourseShape, memberCourse, parsForLobby, useCourses,
} from '../../lib/courses';
import { setCourseForEveryone, setEventCourse, setPlayerCourse } from '../../lib/lobbyService';
import { ParEditor } from './ParEditor';
import { geocodePostcode } from '../../lib/geocode';
import { isValidPostcode } from '../../lib/profile';
import { holesOfCourse, loadCourseHoles } from '../../lib/courseHoles';
import { DIRECTORY_CREDIT, DirectoryCourse, matchScore, placeLabel, searchDirectory, useCourseDirectory } from '../../lib/courseDirectory';
import {
  AlertTriangle, CheckCircle, ChevronDown, ChevronUp, Loader2, LocateFixed, MapPin, Plus, Search, ShieldCheck, Users, X,
} from 'lucide-react';

// Everything a lobby plays comes from the Course List (CONTEXT.md). These
// are the pieces for choosing and adding courses:
//   CoursePicker        search / near me / add, returns a Course
//   HostCoursePanel     the event's course (host, admin)
//   MyCoursePanel       a player's own Player Course
//   PlayerCoursesAdmin  any player's course, or one for everyone (admin)

export function UncheckedBadge() {
  return (
    <span className="inline-flex items-center gap-0.5 bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wide shrink-0" title="An admin hasn't confirmed this course's par yet">
      <AlertTriangle size={9} /> Not checked
    </span>
  );
}

function CourseRow({ course, holes, selected, distance, onPick }: {
  course: Course; holes: 9 | 18; selected: boolean; distance?: number; onPick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      className={`w-full text-left flex items-center justify-between gap-3 p-2.5 rounded-xl border-2 transition-colors ${
        selected ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-slate-100 hover:border-emerald-200'
      }`}
    >
      <div className="min-w-0">
        <div className="font-black text-slate-800 text-sm flex items-center gap-1.5 min-w-0">
          <MapPin size={12} className="text-emerald-500 shrink-0" />
          <span className="truncate">{course.name}</span>
          {!course.checked && <UncheckedBadge />}
        </div>
        <div className="text-[10px] font-bold text-slate-400 uppercase">
          {course.holes} holes · par {sumPars(parsForLobby(course, holes))}
          {course.holes !== holes && (course.holes === 9 ? ' (played twice)' : ' (front nine)')}
          {distance !== undefined && ` · ${formatDistance(distance)} away`}
        </div>
      </div>
      {selected && <CheckCircle size={16} className="text-emerald-600 shrink-0" />}
    </button>
  );
}

// A UK course that isn't in the Course List yet: tapping it starts adding it.
function DirectoryRow({ course, distance, onPick }: { course: DirectoryCourse; distance?: number; onPick: () => void }) {
  const place = placeLabel(course);
  return (
    <button
      type="button"
      onClick={onPick}
      className="w-full text-left flex items-center justify-between gap-3 p-2.5 rounded-xl border-2 border-dashed border-slate-200 bg-white hover:border-emerald-300"
    >
      <div className="min-w-0">
        <div className="font-black text-slate-800 text-sm flex items-center gap-1.5 min-w-0">
          <MapPin size={12} className="text-slate-300 shrink-0" />
          <span className="truncate">{course.name}</span>
        </div>
        <div className="text-[10px] font-bold text-slate-400 uppercase truncate">
          {place || 'UK'}
          {distance !== undefined && ` · ${formatDistance(distance)} away`}
        </div>
      </div>
      <span className="shrink-0 flex items-center gap-0.5 text-emerald-700 font-black text-[10px] uppercase"><Plus size={12} /> Add</span>
    </button>
  );
}

// Choose a course from the Course List, or add one that isn't there. In
// eventWeek mode only 18-hole courses are offered, and a course added needs
// its club's postcode (it may be added from home, after the round).
export function CoursePicker({ holes, selectedId, onPick, eventWeek = false }: {
  holes: 9 | 18;
  selectedId: string | null;
  onPick: (course: Course) => void;
  eventWeek?: boolean;
}) {
  const { courses, loading } = useCourses();
  const [query, setQuery] = useState('');
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [start, setStart] = useState<DirectoryCourse | null>(null);
  const [finding, setFinding] = useState<DirectoryCourse | null>(null);
  const [prefill, setPrefill] = useState<CoursePrefill | undefined>();
  const directory = useCourseDirectory();

  const nearMe = async () => {
    setLocating(true);
    setLocError(null);
    try { setHere(await getCurrentPosition()); } catch (err) { setLocError((err as Error).message); } finally { setLocating(false); }
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = courses
      .filter((c) => (!eventWeek || c.holes === 18) && (!q || c.name.toLowerCase().includes(q) || matchScore(q, c) > 0))
      .map((c) => ({ course: c, distance: here && c.lat !== undefined && c.lng !== undefined ? distanceM(here, { lat: c.lat, lng: c.lng }) : undefined }));
    if (here) rows.sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
    return rows.slice(0, 6);
  }, [courses, query, here, eventWeek]);

  // Every other UK course, from the directory: picking one adds it to the
  // Course List first. Only searched once something is typed or located.
  const more = useMemo(() => {
    if (query.trim().length < 2 && !here) return [];
    const listed = new Set(courses.map((c) => c.id));
    return searchDirectory(directory.courses, query, { near: here, exclude: listed, eventWeek, limit: 8 });
  }, [directory.courses, courses, query, here, eventWeek]);
  const searching = query.trim().length >= 2 || here !== null;

  const closeForm = () => { setAdding(false); setStart(null); setPrefill(undefined); };

  if (finding) {
    return (
      <FindCourse
        course={finding}
        onFound={(course) => { setFinding(null); onPick(course); }}
        onEnter={(known) => { setPrefill(known); setStart(finding); setFinding(null); setAdding(true); }}
        onCancel={() => setFinding(null)}
      />
    );
  }

  if (adding) {
    return (
      <AddCourseForm
        defaultHoles={holes}
        eventWeek={eventWeek}
        start={start ?? undefined}
        prefill={prefill}
        onCancel={closeForm}
        onAdded={(course) => { closeForm(); onPick(course); }}
      />
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-300" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search any UK course or town"
            className="w-full bg-white border-2 border-slate-100 rounded-xl p-2.5 pl-8 text-sm font-bold text-slate-800 focus:border-emerald-400 outline-none"
          />
        </div>
        <button
          type="button"
          onClick={nearMe}
          disabled={locating}
          className="shrink-0 flex items-center gap-1.5 bg-white border-2 border-emerald-200 text-emerald-700 px-3 rounded-xl font-black text-[10px] uppercase hover:bg-emerald-50 disabled:opacity-60"
        >
          {locating ? <Loader2 size={12} className="animate-spin" /> : <LocateFixed size={12} />}
          Near me
        </button>
      </div>
      {locError && <p className="text-xs font-bold text-rose-600">{locError}</p>}
      {loading && <p className="text-xs font-bold text-slate-400">Loading courses...</p>}
      {!loading && shown.length === 0 && more.length === 0 && !(searching && directory.loading) && (
        <p className="text-xs font-bold text-slate-500">
          {searching ? "No UK course matches that. Check the spelling, or add it below." : courses.length === 0 ? 'No courses in the list yet.' : 'No course matches that.'}
        </p>
      )}
      <div className="space-y-1.5">
        {shown.map(({ course, distance }) => (
          <CourseRow key={course.id} course={course} holes={holes} selected={course.id === selectedId} distance={distance} onPick={() => onPick(course)} />
        ))}
      </div>
      {searching && directory.loading && (
        <p className="text-xs font-bold text-slate-400 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Searching every UK course...</p>
      )}
      {more.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest pl-1 pt-1">More UK courses</div>
          {more.map(({ course, distance }) => (
            <DirectoryRow key={course.id} course={course} distance={distance} onPick={() => { if (holes === 18 && !course.short) setFinding(course); else { setStart(course); setAdding(true); } }} />
          ))}
          <p className="text-[9px] font-medium text-slate-300 pl-1">Course names {DIRECTORY_CREDIT}</p>
        </div>
      )}
      <button
        type="button"
        onClick={() => setAdding(true)}
        className="w-full flex items-center justify-center gap-1.5 text-emerald-700 p-2 rounded-xl font-black text-[10px] uppercase hover:bg-emerald-50"
      >
        <Plus size={12} /> Not listed? Add a course
      </button>
    </div>
  );
}

// A course picked from the directory: its scorecard is looked up and saved, so
// there's usually nothing to type. If it can't be found, or takes too long,
// the player enters it from their scorecard instead.
function FindCourse({ course, onFound, onEnter, onCancel }: {
  course: DirectoryCourse; onFound: (course: Course) => void; onEnter: (prefill?: CoursePrefill) => void; onCancel: () => void;
}) {
  const { byId } = useCourses();
  const [choice, setChoice] = useState<string | undefined>();
  const [options, setOptions] = useState<{ id: string; name: string }[] | null>(null);
  const [foundId, setFoundId] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    const timer = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(timer);
  }, [choice]);

  useEffect(() => {
    let live = true;
    lookupCourse(course.id, choice ? { choice } : {}, () => live).then((r) => {
      if (!live) return;
      if (r.status === 'found') setFoundId(r.id);
      else if (r.status === 'choose') setOptions(r.courses);
      else onEnter(r.prefill);
    });
    return () => { live = false; };
    // Once per course, and again for the one chosen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course.id, choice]);

  // It arrives through the live Course List.
  const found = foundId ? byId.get(foundId) : undefined;
  useEffect(() => {
    if (found) onFound(found);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found]);

  return (
    <div className="bg-white border-2 border-emerald-100 rounded-2xl p-4 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-black text-slate-900">{course.name}</p>
          <p className="text-sm font-medium text-slate-500">{placeLabel(course) || 'UK'}</p>
        </div>
        <button type="button" onClick={onCancel} aria-label="Choose another course" className="shrink-0 p-1 text-slate-400 hover:text-slate-700"><X size={18} /></button>
      </div>
      {options && !choice ? (
        <div className="space-y-2">
          <p className="text-sm font-bold text-slate-700">This club has more than one course. Which did you play?</p>
          {options.map((o) => (
            <button key={o.id} type="button" onClick={() => setChoice(o.id)}
              className="w-full text-left p-3 rounded-xl border-2 border-slate-200 font-black text-slate-900 hover:border-emerald-400">{o.name}</button>
          ))}
        </div>
      ) : (
        <p role="status" className="flex items-center gap-2 text-sm font-bold text-emerald-800"><Loader2 size={16} className="shrink-0 animate-spin" /> {slow ? 'Still looking. This can take up to a minute.' : 'Finding your course...'}</p>
      )}
      <button type="button" onClick={() => onEnter()} className="text-sm font-bold text-slate-600 underline underline-offset-2 hover:text-slate-900">Enter it from my scorecard instead</button>
    </div>
  );
}

// Adds a course to the list: found on the map (its par filled in where the
// map has it) or typed in. From a player it's an Unchecked Course, usable
// straight away.
//
// With `start` (a course picked from the UK directory) the name and place
// are filled in, and the map is asked once for that course's hole pars; a
// club with several courses on the map offers each of them.
export function AddCourseForm({ defaultHoles, onCancel, onAdded, eventWeek = false, start, prefill }: {
  defaultHoles: 9 | 18;
  onCancel: () => void;
  onAdded: (course: Course) => void;
  eventWeek?: boolean;
  start?: DirectoryCourse;
  prefill?: CoursePrefill; // what the course API had, when it wasn't enough
}) {
  const { byId } = useCourses();
  const [mapStatus, setMapStatus] = useState<'idle' | 'working' | 'done' | 'error'>(start && !prefill?.pars ? 'working' : 'idle');
  const [mapCourses, setMapCourses] = useState<MapCourse[]>([]);
  const [mapError, setMapError] = useState<string | null>(null);
  const [name, setName] = useState(start?.name ?? '');
  const [holes, setHoles] = useState<9 | 18>(eventWeek ? 18 : start?.short ? 9 : defaultHoles);
  const [postcode, setPostcode] = useState(start?.postcode ?? '');
  const [pars, setPars] = useState<number[]>(() => prefill?.pars ?? Array.from({ length: 18 }, () => DEFAULT_PAR));
  const [fromMap, setFromMap] = useState<{ mapId: string; lat?: number; lng?: number; known: number; missing: number[] } | null>(
    start ? { mapId: start.id, lat: start.lat, lng: start.lng, known: prefill?.pars ? 18 : 0, missing: [] } : null,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  // The new course arrives through the live Course List listener.
  useEffect(() => {
    const course = pendingId ? byId.get(pendingId) : undefined;
    if (course) {
      setPendingId(null);
      onAdded(course);
    }
  }, [pendingId, byId, onAdded]);

  // A directory course: its holes on the map, if anyone has mapped them.
  useEffect(() => {
    if (!start || prefill?.pars) return;
    let live = true;
    // The holes shipped with the directory; the live map only if they're not there.
    loadCourseHoles()
      .then((all) => holesOfCourse(all, start), () => [])
      .then((known) => (known.length > 0 ? known : findMapCoursesNear(start.lat, start.lng)))
      .then((found) => {
        if (!live) return;
        const mine = found.filter((c) => c.id === start.id || c.id.startsWith(`${start.id}-`));
        const listed = mine.length === 1 ? byId.get(mine[0].id) : undefined;
        if (listed) { onAdded(listed); return; }
        if (mine.length === 1) {
          useMapCourse(mine[0]);
          setMapStatus('idle');
        } else if (mine.length > 1) {
          setMapCourses(mine);
          setMapStatus('done');
        } else {
          setMapStatus('idle');
        }
      })
      .catch(() => { if (live) setMapStatus('idle'); }); // the scorecard will do
    return () => { live = false; };
    // Once per course picked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start?.id]);

  // A course with a point on the map needs no postcode to place it.
  const hasPoint = fromMap?.lat !== undefined && fromMap?.lng !== undefined;
  const needsPostcode = eventWeek && !hasPoint;

  const searchMap = async () => {
    setMapStatus('working');
    setMapError(null);
    try {
      const { lat, lng } = await getCurrentPosition();
      setMapCourses(await findMapCoursesNear(lat, lng));
      setMapStatus('done');
    } catch (err) {
      setMapError((err as Error).message);
      setMapStatus('error');
    }
  };

  const useMapCourse = (c: MapCourse) => {
    const shape = mapCourseShape(c.holePars);
    setName(c.name);
    const holeCount = eventWeek ? 18 : shape.holes;
    setHoles(holeCount);
    setPars(Array.from({ length: 18 }, (_, i) => shape.pars[i] ?? DEFAULT_PAR));
    setFromMap({
      mapId: c.id, lat: c.lat, lng: c.lng, known: shape.known,
      missing: Array.from({ length: holeCount }, (_, i) => i + 1).filter((h) => !shape.pars[h - 1]),
    });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      let point: { lat?: number; lng?: number } = fromMap ? { lat: fromMap.lat, lng: fromMap.lng } : {};
      if (!fromMap) {
        // A typed course is placed by its postcode in the Event Week (the
        // player may be at home); otherwise where the player is, so "Near
        // me" finds it.
        point = eventWeek
          ? (await geocodePostcode(postcode)) ?? {}
          : await getCurrentPosition().catch(() => ({}));
      }
      const { id } = await addCourse({
        name: name.trim(), holes, pars: pars.slice(0, holes), ...point,
        ...(fromMap ? { mapId: fromMap.mapId } : {}),
        ...(postcode.trim() ? { postcode: postcode.trim() } : {}),
      });
      setPendingId(id);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border-2 border-emerald-100 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-xs font-black text-slate-700 uppercase tracking-widest">Add a course</div>
        <button type="button" onClick={onCancel} className="text-slate-300 hover:text-slate-600"><X size={16} /></button>
      </div>

      {start && (
        <div className="bg-emerald-50 rounded-xl p-3 text-xs font-bold text-emerald-800">
          <div className="font-black">{start.name}</div>
          <div className="text-[10px] uppercase text-emerald-600">{placeLabel(start) || 'UK'}</div>
          {mapStatus === 'working' && (
            <div className="flex items-center gap-1.5 text-emerald-700 mt-1"><Loader2 size={12} className="animate-spin" /> Looking up its holes...</div>
          )}
        </div>
      )}
      {start && mapStatus === 'done' && mapCourses.length > 1 && (
        <p className="text-xs font-bold text-slate-600">This club has more than one course. Which did you play?</p>
      )}

      {!start && <button
        type="button"
        onClick={searchMap}
        disabled={mapStatus === 'working'}
        className="w-full flex items-center justify-center gap-2 bg-emerald-50 text-emerald-700 p-2.5 rounded-xl font-black text-[10px] uppercase hover:bg-emerald-100 disabled:opacity-60"
      >
        {mapStatus === 'working' ? <Loader2 size={12} className="animate-spin" /> : <LocateFixed size={12} />}
        {mapStatus === 'working' ? 'Looking on the map...' : 'Find courses around me on the map'}
      </button>}
      {mapStatus === 'error' && <p className="text-xs font-bold text-rose-600">{mapError} You can type the course in below.</p>}
      {mapStatus === 'done' && mapCourses.length === 0 && <p className="text-xs font-bold text-slate-500">No golf course on the map near you. Type it in below.</p>}
      {mapStatus === 'done' && mapCourses.length > 0 && (
        <div className="space-y-1.5">
          {mapCourses.map((c) => {
            const shape = mapCourseShape(c.holePars);
            const listed = byId.get(c.id);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => (listed ? onAdded(listed) : useMapCourse(c))}
                className={`w-full text-left p-2.5 rounded-xl border-2 ${fromMap?.mapId === c.id ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-slate-100 hover:border-emerald-200'}`}
              >
                <div className="font-black text-slate-800 text-sm truncate">{c.name}</div>
                <div className="text-[10px] font-bold text-slate-400 uppercase">
                  {start ? '' : c.inside ? "You're here · " : `${formatDistance(c.distanceM)} away · `}{listed ? 'already in the list, tap to use it' : `par for ${shape.known} of ${shape.holes} holes on the map`}
                </div>
              </button>
            );
          })}
        </div>
      )}

      <div className="space-y-1">
        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest pl-1">Course name</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Wentworth — West Course"
          className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl p-2.5 text-sm font-bold text-slate-800 focus:border-emerald-400 outline-none"
        />
      </div>
      {eventWeek ? (
        <div className="space-y-1">
          <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest pl-1">Club postcode{needsPostcode ? '' : ' (optional)'}</label>
          <input
            value={postcode}
            onChange={(e) => setPostcode(e.target.value)}
            maxLength={12}
            placeholder="e.g. B76 9PR"
            className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl p-2.5 text-sm font-bold text-slate-800 focus:border-emerald-400 outline-none uppercase"
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {([9, 18] as const).map((h) => (
            <button key={h} type="button" onClick={() => setHoles(h)}
              className={`p-2 rounded-xl font-black text-xs border-2 ${holes === h ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-slate-50 border-slate-100 text-slate-600'}`}>
              {h} holes
            </button>
          ))}
        </div>
      )}
      {fromMap && mapStatus !== 'working' && fromMap.known === 0 && (
        <p className="text-xs font-bold text-amber-700">Set the par for each hole from your scorecard before adding.</p>
      )}
      {fromMap && fromMap.known > 0 && fromMap.missing.length > 0 && (
        <p className="text-xs font-bold text-amber-700">
          The map has no par for {fromMap.missing.length === 1 ? 'hole' : 'holes'} {fromMap.missing.join(', ')}. Set {fromMap.missing.length === 1 ? 'it' : 'them'} from your scorecard, and check the rest.
        </p>
      )}
      {fromMap && fromMap.known > 0 && fromMap.missing.length === 0 && (
        <p className="text-xs font-bold text-emerald-700">Pars filled in for you. Check them against your scorecard.</p>
      )}
      <ParEditor holes={holes} value={pars.slice(0, holes)} onChange={(next) => setPars((prev) => [...next, ...prev.slice(next.length)])} />
      {error && <p className="text-xs font-bold text-rose-600">{error}</p>}
      <button
        type="button"
        onClick={save}
        disabled={saving || mapStatus === 'working' || name.trim().length < 3
          || (needsPostcode && !isValidPostcode(postcode))
          || (postcode.trim() !== '' && !isValidPostcode(postcode))}
        className="w-full flex items-center justify-center gap-2 bg-slate-900 text-white p-3 rounded-xl font-black text-xs uppercase hover:bg-slate-800 disabled:opacity-40"
      >
        {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
        {saving ? 'Adding...' : `Add course (par ${sumPars(pars.slice(0, holes))})`}
      </button>
      <p className="text-[10px] text-slate-400 font-medium">
        {eventWeek
          ? "Copy the men's pars from your scorecard. You can submit your round straight away; it gets points once an admin has checked the course."
          : 'You can use it straight away. An admin checks the par afterwards.'}
      </p>
    </div>
  );
}

export function CourseLabel({ courseRef, pars }: { courseRef: CourseRef | null; pars: number[] }) {
  const { byId } = useCourses();
  const course = courseRef ? byId.get(courseRef.id) : undefined;
  return (
    <div className="font-black text-slate-800 text-sm flex items-center flex-wrap gap-x-1.5 gap-y-0.5 min-w-0">
      <MapPin size={12} className="text-emerald-500 shrink-0" />
      <span className="break-words">{courseRef ? courseRef.name : 'No course yet'}</span>
      <span className="text-slate-400 shrink-0">· par {sumPars(pars)}</span>
      {course && !course.checked && <UncheckedBadge />}
    </div>
  );
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try { await fn(); after?.(); } catch (err) { setError(err instanceof Error ? err.message : 'Something went wrong.'); } finally { setBusy(false); }
  };
  return { busy, error, run };
}

// The event's course: what everyone without a Player Course plays.
export function HostCoursePanel({ lobby }: { lobby: Lobby }) {
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAction();
  const current = lobbyCourse(lobby);
  const pars = lobby.pars ?? Array.from({ length: lobby.holes }, () => DEFAULT_PAR);

  return (
    <div className="bg-slate-50 border-2 border-slate-100 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Event course</div>
          <CourseLabel courseRef={current} pars={pars} />
        </div>
        <button type="button" onClick={() => setOpen((v) => !v)}
          className="shrink-0 bg-white border-2 border-slate-100 text-slate-600 px-3 py-1.5 rounded-lg font-black text-[10px] uppercase hover:bg-slate-100">
          {open ? 'Close' : current ? 'Change' : 'Choose'}
        </button>
      </div>
      {!current && !open && <p className="text-xs font-bold text-amber-700">Every hole is par 4 until you choose the course.</p>}
      {open && (
        <CoursePicker holes={lobby.holes} selectedId={current?.id ?? null}
          onPick={(c) => run(() => setEventCourse(lobby.id, c.id), () => setOpen(false))} />
      )}
      {busy && <p className="text-xs font-bold text-slate-400 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Saving...</p>}
      {error && <p className="text-xs font-bold text-rose-600">{error}</p>}
      <p className="text-[10px] text-slate-400 font-medium">Players at a different course choose their own. You can change this until someone playing it enters a score.</p>
    </div>
  );
}

// The player's own course. With `suggest` (a live event) the listed course
// they're standing at is offered in one tap if it isn't what they're
// playing. It's never switched for them: their score to par would jump.
export function MyCoursePanel({ lobby, member, suggest }: { lobby: Lobby; member: LobbyMember; suggest: boolean }) {
  const { courses } = useCourses();
  const [open, setOpen] = useState(false);
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const { busy, error, run } = useAction();
  const own = memberCourse(member);
  const playing = own ?? lobbyCourse(lobby);
  const pars = member.pars ?? lobby.pars ?? Array.from({ length: lobby.holes }, () => DEFAULT_PAR);

  useEffect(() => {
    if (suggest) getCurrentPosition().then(setHere).catch(() => {});
  }, [suggest]);

  const atCourse = useMemo(() => {
    if (!here) return null;
    let best: { course: Course; d: number } | null = null;
    for (const c of courses) {
      if (c.lat === undefined || c.lng === undefined) continue;
      const d = distanceM(here, { lat: c.lat, lng: c.lng });
      if (d <= AT_COURSE_M && (!best || d < best.d)) best = { course: c, d };
    }
    return best?.course ?? null;
  }, [here, courses]);
  const suggestion = atCourse && !dismissed && atCourse.id !== playing?.id ? atCourse : null;

  const choose = (courseId: string | null) => run(() => setPlayerCourse(lobby.id, member.id, courseId), () => setOpen(false));

  return (
    <div className="bg-white border-2 border-slate-100 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{own ? 'Your course' : 'Your course (the event\'s)'}</div>
          <CourseLabel courseRef={playing} pars={pars} />
          {member.courseChangedByAdmin && <div className="text-[10px] font-bold text-blue-600 uppercase">Changed by an admin</div>}
        </div>
        <button type="button" onClick={() => setOpen((v) => !v)}
          className="shrink-0 bg-slate-100 text-slate-600 px-3 py-1.5 rounded-lg font-black text-[10px] uppercase hover:bg-slate-200">
          {open ? 'Close' : 'Change'}
        </button>
      </div>

      {!open && suggestion && (
        <div className="bg-emerald-50 border-2 border-emerald-100 rounded-xl p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-bold text-emerald-800">
              You're at <span className="font-black">{suggestion.name}</span> (par {sumPars(parsForLobby(suggestion, lobby.holes))}), not {playing ? playing.name : 'the event course'}.
            </p>
            <button type="button" onClick={() => setDismissed(true)} className="text-emerald-400 hover:text-emerald-700 shrink-0" title="Not now"><X size={14} /></button>
          </div>
          <button type="button" onClick={() => choose(suggestion.id)} disabled={busy}
            className="w-full bg-emerald-600 text-white p-2 rounded-lg font-black text-[10px] uppercase hover:bg-emerald-700 disabled:opacity-50">
            Play {suggestion.name}
          </button>
        </div>
      )}

      {open && (
        <div className="space-y-2">
          <CoursePicker holes={lobby.holes} selectedId={playing?.id ?? null} onPick={(c) => choose(c.id)} />
          {own && (
            <button type="button" onClick={() => choose(null)} disabled={busy}
              className="w-full bg-slate-100 text-slate-600 p-2.5 rounded-xl font-black text-[10px] uppercase hover:bg-slate-200 disabled:opacity-50">
              Play the event's course instead
            </button>
          )}
          <p className="text-[10px] text-slate-400 font-medium">Only changes your card. You can change it until you enter your first score; after that, ask an admin.</p>
        </div>
      )}
      {busy && <p className="text-xs font-bold text-slate-400 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Saving...</p>}
      {error && <p className="text-xs font-bold text-rose-600">{error}</p>}
    </div>
  );
}

// Admin only: every player's course, any time, and one course for everyone.
export function PlayerCoursesAdmin({ lobby, members }: { lobby: Lobby; members: LobbyMember[] }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const ownCount = members.filter((m) => memberCourse(m)).length;
  const eventCourse = lobbyCourse(lobby);

  return (
    <div className="bg-blue-50 border-2 border-blue-100 rounded-2xl p-4 space-y-3">
      <button type="button" onClick={() => setOpen((v) => !v)} className="w-full flex items-center justify-between gap-2 text-blue-700">
        <span className="flex items-center gap-2 font-black text-xs uppercase tracking-widest"><ShieldCheck size={14} /> Players' courses (admin)</span>
        <span className="flex items-center gap-2 text-[10px] font-black uppercase">
          {ownCount > 0 ? `${ownCount} on their own course` : 'All on the event course'}
          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </span>
      </button>

      {open && (
        <div className="space-y-2">
          <div className="bg-white border-2 border-blue-100 rounded-xl p-3 space-y-2">
            <button type="button" onClick={() => setEditing(editing === '*' ? null : '*')}
              className="w-full flex items-center justify-between text-xs font-black text-slate-700 uppercase tracking-widest">
              <span className="flex items-center gap-2"><Users size={13} /> Everyone on one course</span>
              {editing === '*' ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {editing === '*' && (
              <CoursePicker holes={lobby.holes} selectedId={eventCourse?.id ?? null}
                onPick={(c) => {
                  if (!confirm(`Put all ${members.length} players on ${c.name}?${ownCount ? ` ${ownCount} on their own course will be moved.` : ''}`)) return;
                  run(() => setCourseForEveryone(lobby.id, c.id), () => setEditing(null));
                }} />
            )}
          </div>
          {members.map((m) => {
            const own = memberCourse(m);
            return (
              <div key={m.id} className="bg-white border-2 border-slate-100 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-black text-slate-800 text-sm truncate">{m.name}</div>
                    <div className="text-[10px] font-bold text-slate-400 uppercase truncate">
                      {own ? own.name : `Event course${eventCourse ? ` · ${eventCourse.name}` : ''}`}
                      {m.courseChangedByAdmin && ' · changed by admin'}
                    </div>
                  </div>
                  <button type="button" onClick={() => setEditing(editing === m.id ? null : m.id)}
                    className="shrink-0 bg-slate-100 text-slate-600 px-3 py-1.5 rounded-lg font-black text-[10px] uppercase hover:bg-slate-200">
                    {editing === m.id ? 'Close' : 'Change'}
                  </button>
                </div>
                {editing === m.id && (
                  <div className="space-y-2">
                    <CoursePicker holes={lobby.holes} selectedId={(own ?? eventCourse)?.id ?? null}
                      onPick={(c) => run(() => setPlayerCourse(lobby.id, m.id, c.id), () => setEditing(null))} />
                    {own && (
                      <button type="button" onClick={() => run(() => setPlayerCourse(lobby.id, m.id, null), () => setEditing(null))}
                        className="w-full bg-slate-100 text-slate-600 p-2 rounded-xl font-black text-[10px] uppercase hover:bg-slate-200">
                        Back to the event course
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {busy && <p className="text-xs font-bold text-slate-400 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Saving...</p>}
          {error && <p className="text-xs font-bold text-rose-600">{error}</p>}
        </div>
      )}
    </div>
  );
}
