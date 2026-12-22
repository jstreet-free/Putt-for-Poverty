import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, Camera, CheckCircle, ChevronDown, ChevronUp, Clock, Flag, Loader2, LocateFixed,
  MapPin, Plus, Send, XCircle,
} from 'lucide-react';
import { Course, EventSettings, Round } from '../types';
import { useCourses } from '../lib/courses';
import { CoursePicker, UncheckedBadge } from '../components/lobby/CoursePanels';
import { subscribeToEventSettings, DEFAULT_EVENT_SETTINGS } from '../lib/eventSettingsService';
import { isCompleteProfile } from '../lib/profile';
import { ROUND_PRICE_GBP } from '../lib/eventPromo';
import { eventWindow, submissionWindowError, validateMarkerName, validateStrokes, MAX_HOLE_STROKES } from '../lib/roundRules';
import { scoreRound } from '../lib/eventScoring';
import { TEE_LABEL, eventReadiness, sum, teeForGender, teePars } from '../lib/tees';
import {
  checkInHere, localDay, submitRound, todayLocal, uploadRoundImage, useMyCheckIns, useMyRounds,
} from '../lib/roundsService';

// My Rounds in the Event Week: check in at the tee, submit a card afterwards,
// and see your own rounds and points. Nobody else's: see CONTEXT.md, Players
// List.
export function EventRounds({ user, userDoc, participant }: { user: any; userDoc: any; participant: any }) {
  const [settings, setSettings] = useState<EventSettings>(DEFAULT_EVENT_SETTINGS);
  useEffect(() => subscribeToEventSettings(setSettings), []);
  const { rounds, loading } = useMyRounds(user?.uid);
  const { byId } = useCourses();
  const [showForm, setShowForm] = useState(false);
  const [justSubmitted, setJustSubmitted] = useState(false);

  const week = eventWindow(settings);
  const complete = isCompleteProfile(userDoc);
  const credits = Math.max(0, (participant?.paidRounds || 0) - (participant?.usedRounds || 0));
  const open = !!week && submissionWindowError(settings, todayLocal(), Date.now()) === null;
  const inGrace = !!week && !open && Date.now() <= week.deadline && todayLocal() > week.endDay;

  return (
    <div className="max-w-3xl mx-auto px-4 py-12 space-y-8">
      <div className="space-y-2">
        <h1 className="text-4xl font-black text-slate-800 tracking-tight">MY <span className="text-emerald-600">ROUNDS</span></h1>
        <p className="text-slate-500 font-medium">
          {week
            ? `Event Week: ${week.startDay} to ${week.endDay}. Cards can come in until 48 hours after the last day.`
            : 'The Event Week dates will appear here once the organisers set them.'}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="bg-emerald-600 text-white rounded-3xl p-5">
          <div className="text-[10px] font-black uppercase tracking-widest opacity-80">Credits left</div>
          <div className="text-4xl font-black">{credits}</div>
          <Link to="/register#buy-rounds" className="text-[10px] font-black uppercase tracking-widest underline opacity-90">Buy another round</Link>
        </div>
        <div className="bg-white border-2 border-slate-100 rounded-3xl p-5">
          <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Your tees</div>
          <div className="text-lg font-black text-slate-800">
            {teeForGender(userDoc?.gender) ? TEE_LABEL[teeForGender(userDoc?.gender)!] : 'Set on your profile'}
          </div>
          <div className="text-xs font-bold text-slate-400">Handicap index {userDoc?.handicap ?? '-'}</div>
        </div>
      </div>

      {!complete ? (
        <Notice tone="warn">
          Finish your <Link to="/register" className="underline">profile</Link> first: we need your club, CDH number and handicap proof before you can submit rounds.
        </Notice>
      ) : (
        <>
          <CheckInCard uid={user.uid} open={open} />

          {justSubmitted && (
            <Notice tone="good">Round submitted. An organiser will check your card; you'll see the result below.</Notice>
          )}

          {open && (justSubmitted || rounds.length > 0) && <PlayAgain credits={credits} />}

          {(open || inGrace) && (
            showForm ? (
              <SubmitRoundForm
                uid={user.uid}
                userDoc={userDoc}
                settings={settings}
                credits={credits}
                onCancel={() => setShowForm(false)}
                onSubmitted={() => { setShowForm(false); setJustSubmitted(true); }}
              />
            ) : (
              <button
                onClick={() => { setShowForm(true); setJustSubmitted(false); }}
                className="w-full flex items-center justify-center gap-2 bg-slate-900 text-white p-5 rounded-2xl font-black text-lg hover:bg-emerald-600 transition-colors shadow-lg"
              >
                <Plus size={20} /> SUBMIT A ROUND
              </button>
            )
          )}
          {!open && !inGrace && week && (
            <Notice tone="info">
              {todayLocal() < week.startDay
                ? `Rounds open on ${week.startDay}. Until then, make sure your profile is complete and you have a credit.`
                : 'The Event Week is over and no more rounds can be submitted.'}
            </Notice>
          )}
        </>
      )}

      <section className="space-y-3">
        <h2 className="text-xs font-black text-slate-400 uppercase tracking-widest">Your rounds</h2>
        {loading && <p className="text-sm font-bold text-slate-400">Loading...</p>}
        {!loading && rounds.length === 0 && <p className="text-sm font-bold text-slate-400">No rounds yet.</p>}
        {rounds.map((r) => <RoundCard key={r.id} round={r} course={byId.get(r.courseId)} />)}
      </section>
    </div>
  );
}

function Notice({ tone, children }: { tone: 'warn' | 'good' | 'info' | 'bad'; children: React.ReactNode }) {
  const styles = {
    warn: 'bg-orange-50 border-orange-100 text-orange-800',
    good: 'bg-emerald-50 border-emerald-100 text-emerald-800',
    info: 'bg-blue-50 border-blue-100 text-blue-800',
    bad: 'bg-rose-50 border-rose-100 text-rose-800',
  }[tone];
  return <div className={`border-2 rounded-2xl px-4 py-3 text-sm font-bold ${styles}`}>{children}</div>;
}

function CheckInCard({ uid, open }: { uid: string; open: boolean }) {
  const checkIns = useMyCheckIns(uid);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = checkIns.filter((c) => localDay(c.at) === todayLocal());

  const checkIn = async () => {
    setBusy(true);
    setError(null);
    try { await checkInHere(uid); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="bg-white border-2 border-slate-100 rounded-3xl p-6 space-y-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-black text-slate-800 uppercase tracking-tight flex items-center gap-2"><LocateFixed size={18} className="text-emerald-600" /> At the first tee?</h2>
          <p className="text-sm text-slate-500 font-medium">One tap records that you're at the course. It's optional, but it helps us check your round.</p>
        </div>
        <button
          onClick={checkIn}
          disabled={busy || !open}
          className="shrink-0 flex items-center gap-2 bg-emerald-600 text-white px-4 py-3 rounded-2xl font-black text-xs uppercase hover:bg-emerald-700 disabled:opacity-50"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <MapPin size={14} />}
          I'm teeing off
        </button>
      </div>
      {error && <p className="text-xs font-bold text-rose-600">{error}</p>}
      {today.length > 0 && (
        <ul className="space-y-1">
          {today.map((c) => (
            <li key={c.id} className="text-xs font-bold text-emerald-700 flex items-center gap-1.5">
              <CheckCircle size={12} /> Checked in at {new Date(c.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              {c.roundId && <span className="text-slate-400">· used for a round</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SubmitRoundForm({ uid, userDoc, settings, credits, onCancel, onSubmitted }: {
  uid: string;
  userDoc: any;
  settings: EventSettings;
  credits: number;
  onCancel: () => void;
  onSubmitted: () => void;
}) {
  const checkIns = useMyCheckIns(uid);
  const tee = teeForGender(userDoc?.gender);
  const week = eventWindow(settings)!;
  const today = todayLocal();

  const [course, setCourse] = useState<Course | null>(null);
  const [datePlayed, setDatePlayed] = useState(today <= week.endDay ? today : week.endDay);
  const [strokes, setStrokes] = useState<string[]>(() => Array(18).fill(''));
  const [cardFile, setCardFile] = useState<File | null>(null);
  const [igolfFile, setIgolfFile] = useState<File | null>(null);
  const [markerName, setMarkerName] = useState('');
  const [markerCdh, setMarkerCdh] = useState('');
  const [checkInId, setCheckInId] = useState<string>('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const dayCheckIns = checkIns.filter((c) => localDay(c.at) === datePlayed && !c.roundId);
  useEffect(() => {
    // Pick the day's latest unused check-in by default.
    setCheckInId(dayCheckIns[0]?.id ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datePlayed, checkIns.length]);

  const parsedStrokes = strokes.map((s) => (s.trim() === '' ? null : Number(s)));
  const pars = course && tee ? teePars(course, tee) : null;
  const preview = useMemo(() => {
    if (!course || !tee || validateStrokes(parsedStrokes)) return null;
    return scoreRound({ strokes: parsedStrokes, handicapIndex: userDoc?.handicap ?? 0, course, tee });
  }, [course, tee, strokes, userDoc?.handicap]);
  const gross = parsedStrokes.reduce<number>((t, s) => t + (s ?? 0), 0);

  const setHole = (i: number, value: string) =>
    setStrokes((prev) => prev.map((s, j) => (j === i ? value.replace(/\D/g, '').slice(0, 2) : s)));

  const submit = async () => {
    setError(null);
    const problem =
      (!course && 'Choose the course you played.') ||
      submissionWindowError(settings, datePlayed, Date.now()) ||
      validateStrokes(parsedStrokes) ||
      (!cardFile && 'Add a photo of your signed scorecard.') ||
      validateMarkerName(markerName) ||
      (credits < 1 && 'Each round needs a credit. Buy one on your profile page first.');
    if (problem) { setError(problem); return; }

    try {
      setBusy('Uploading your card...');
      const cardPhotoUrl = await uploadRoundImage(uid, 'card', cardFile!);
      const igolfScreenshotUrl = igolfFile ? (setBusy('Uploading your screenshot...'), await uploadRoundImage(uid, 'igolf', igolfFile)) : undefined;
      setBusy('Submitting...');
      await submitRound({
        courseId: course!.id,
        datePlayed,
        strokes: parsedStrokes,
        cardPhotoUrl,
        markerName: markerName.trim(),
        ...(markerCdh.trim() ? { markerCdh: markerCdh.trim() } : {}),
        ...(igolfScreenshotUrl ? { igolfScreenshotUrl } : {}),
        ...(checkInId ? { checkInId } : {}),
      });
      onSubmitted();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="bg-white border-2 border-emerald-100 rounded-[2rem] p-6 md:p-8 space-y-6 shadow-xl">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-black text-slate-800 tracking-tight">SUBMIT A ROUND</h2>
        <button onClick={onCancel} className="text-xs font-black text-slate-400 uppercase hover:text-slate-700">Cancel</button>
      </div>

      <Step n={1} title="Where did you play?">
        {course ? (
          <div className="flex items-center justify-between gap-3 bg-emerald-50 border-2 border-emerald-100 rounded-xl p-3">
            <div className="min-w-0">
              <div className="font-black text-slate-800 text-sm truncate flex items-center gap-1.5">
                {course.name} {!course.checked && <UncheckedBadge />}
              </div>
              <div className="text-[10px] font-bold text-slate-500 uppercase">
                {tee ? TEE_LABEL[tee] : ''}{pars ? ` · par ${sum(pars)}` : ''}
                {!eventReadiness(course).ready && " · points appear once an admin has checked this course"}
              </div>
            </div>
            <button onClick={() => setCourse(null)} className="text-[10px] font-black text-emerald-700 uppercase shrink-0">Change</button>
          </div>
        ) : (
          <CoursePicker holes={18} selectedId={null} onPick={setCourse} eventWeek />
        )}
      </Step>

      <Step n={2} title="When?">
        <input
          type="date"
          value={datePlayed}
          min={week.startDay}
          max={today < week.endDay ? today : week.endDay}
          onChange={(e) => setDatePlayed(e.target.value)}
          className="bg-slate-50 border-2 border-slate-100 rounded-xl p-3 font-bold text-slate-800 focus:border-emerald-400 outline-none"
        />
      </Step>

      <Step n={3} title="Your scores, from the card">
        <p className="text-xs text-slate-500 font-medium">Strokes on each hole. Leave a hole blank if you picked up (it scores 0 points).</p>
        <div className="grid grid-cols-6 sm:grid-cols-9 gap-1.5">
          {strokes.map((s, i) => (
            <label key={i} className="bg-slate-50 border-2 border-slate-100 rounded-lg p-1 text-center focus-within:border-emerald-400">
              <span className="block text-[9px] font-black text-slate-400">H{i + 1}{pars ? ` · p${pars[i]}` : ''}</span>
              <input
                inputMode="numeric"
                value={s}
                onChange={(e) => setHole(i, e.target.value)}
                aria-label={`Strokes on hole ${i + 1}`}
                className="w-full bg-transparent text-center text-lg font-black text-slate-800 outline-none"
              />
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-4 text-xs font-black text-slate-500 uppercase">
          <span>Out {parsedStrokes.slice(0, 9).reduce<number>((t, x) => t + (x ?? 0), 0)}</span>
          <span>In {parsedStrokes.slice(9).reduce<number>((t, x) => t + (x ?? 0), 0)}</span>
          <span>Total {gross}</span>
          {preview && <span className="text-emerald-600">{preview.total} Stableford points</span>}
        </div>
        {parsedStrokes.some((x) => x !== null && (x < 1 || x > MAX_HOLE_STROKES)) && (
          <p className="text-xs font-bold text-rose-600">Each hole is 1 to {MAX_HOLE_STROKES} strokes.</p>
        )}
      </Step>

      <Step n={4} title="Proof">
        <FilePick
          label="Photo of your signed scorecard"
          required
          file={cardFile}
          onPick={setCardFile}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Marker's full name *</span>
            <input value={markerName} onChange={(e) => setMarkerName(e.target.value)} maxLength={80} placeholder="Who signed your card"
              className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl p-3 text-sm font-bold text-slate-800 focus:border-emerald-400 outline-none" />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Marker's CDH number (if known)</span>
            <input value={markerCdh} onChange={(e) => setMarkerCdh(e.target.value)} maxLength={20} inputMode="numeric"
              className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl p-3 text-sm font-bold text-slate-800 focus:border-emerald-400 outline-none" />
          </label>
        </div>
        <FilePick
          label="Screenshot of this round in My England Golf (optional, but it helps)"
          file={igolfFile}
          onPick={setIgolfFile}
        />
        <div className="space-y-1">
          <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Check-in</span>
          {dayCheckIns.length === 0 ? (
            <p className="text-xs font-bold text-slate-400">No check-in on {datePlayed}. That's fine; your round will just be looked at a little more closely.</p>
          ) : (
            <select value={checkInId} onChange={(e) => setCheckInId(e.target.value)}
              className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl p-3 text-sm font-bold text-slate-800 outline-none">
              {dayCheckIns.map((c) => (
                <option key={c.id} value={c.id}>Checked in at {new Date(c.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</option>
              ))}
              <option value="">Don't use a check-in</option>
            </select>
          )}
        </div>
      </Step>

      {error && <Notice tone="bad">{error}</Notice>}
      <button
        onClick={submit}
        disabled={!!busy}
        className="w-full flex items-center justify-center gap-2 bg-emerald-600 text-white p-5 rounded-2xl font-black text-lg hover:bg-emerald-700 disabled:opacity-60"
      >
        {busy ? <Loader2 size={20} className="animate-spin" /> : <Send size={20} />}
        {busy ?? 'SUBMIT ROUND (USES 1 CREDIT)'}
      </button>
      <p className="text-[10px] text-slate-400 font-bold text-center">
        You can't edit a round once it's sent. If something's wrong, an organiser can reject it and give the credit back.
      </p>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-xs font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
        <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px]">{n}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function FilePick({ label, file, onPick, required = false }: {
  label: string; file: File | null; onPick: (f: File | null) => void; required?: boolean;
}) {
  return (
    <label className="flex items-center gap-3 w-full bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl p-4 font-bold text-slate-500 cursor-pointer hover:border-emerald-400 hover:text-emerald-700 transition-colors">
      {file ? <CheckCircle size={18} className="text-emerald-600 shrink-0" /> : <Camera size={18} className="shrink-0" />}
      <span className="truncate text-sm">{file ? file.name : `${label}${required ? ' *' : ''}`}</span>
      <input type="file" accept="image/*" className="hidden" onChange={(e) => onPick(e.target.files?.[0] || null)} />
    </label>
  );
}

const STATUS = {
  submitted: { label: 'Waiting for a check', icon: Clock, className: 'bg-blue-50 text-blue-700' },
  approved: { label: 'Approved', icon: CheckCircle, className: 'bg-emerald-50 text-emerald-700' },
  rejected: { label: 'Rejected', icon: XCircle, className: 'bg-rose-50 text-rose-700' },
} as const;

// After a round: only the best one counts, so another round is another
// chance, and another £20 for the charity.
function PlayAgain({ credits }: { credits: number }) {
  return (
    <div className="bg-gradient-to-r from-orange-500 to-orange-400 text-white rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-lg">
      <div>
        <p className="text-lg font-black">Think you can beat it?</p>
        <p className="text-sm font-medium text-orange-50">
          Only your best round counts, so play again. {credits > 0
            ? `You've got ${credits} credit${credits === 1 ? '' : 's'} left.`
            : `Another round is another £${ROUND_PRICE_GBP} for the kids of Nechells.`}
        </p>
      </div>
      {credits === 0 && (
        <Link to="/register#buy-rounds" className="bg-white text-orange-600 px-5 py-2.5 rounded-full font-black text-sm uppercase hover:bg-orange-50">
          Buy another round · £{ROUND_PRICE_GBP}
        </Link>
      )}
    </div>
  );
}

function RoundCard({ round, course }: { round: Round; course?: Course }) {
  const [open, setOpen] = useState(false);
  const status = STATUS[round.status];
  const scored = course
    ? scoreRound({ strokes: round.strokes, handicapIndex: round.handicapIndex, handicapOverride: round.handicapOverride, course, tee: round.tee })
    : null;
  const pars = course ? teePars(course, round.tee) : null;

  return (
    <div className="bg-white border-2 border-slate-100 rounded-2xl p-4 space-y-3">
      <button onClick={() => setOpen((v) => !v)} className="w-full flex items-center justify-between gap-3 text-left">
        <div className="min-w-0">
          <div className="font-black text-slate-800 truncate flex items-center gap-1.5"><Flag size={14} className="text-emerald-600 shrink-0" />{round.courseName}</div>
          <div className="text-xs font-bold text-slate-400">{round.datePlayed} · marked by {round.markerName}</div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {round.status !== 'rejected' && (
            scored
              ? <span className="text-2xl font-black text-slate-900">{scored.total}<span className="text-xs text-slate-400"> pts</span></span>
              : <span className="text-[10px] font-black text-slate-400 uppercase text-right">Points once<br />course is checked</span>
          )}
          <span className={`flex items-center gap-1 text-[10px] font-black uppercase px-2 py-1 rounded-lg ${status.className}`}>
            <status.icon size={12} /> {status.label}
          </span>
          {open ? <ChevronUp size={16} className="text-slate-300" /> : <ChevronDown size={16} className="text-slate-300" />}
        </div>
      </button>

      {round.status === 'rejected' && round.rejection && (
        <div className="bg-rose-50 border border-rose-100 rounded-xl p-3 text-sm space-y-1">
          <p className="font-bold text-rose-800 flex items-center gap-1.5"><AlertTriangle size={14} /> "{round.rejection.reason}"</p>
          <p className="text-xs font-bold text-rose-600">
            {round.rejection.creditReturned ? 'Your credit has been returned, so you can submit the round again.' : 'The credit for this round was not returned.'}
          </p>
        </div>
      )}

      {open && (
        <div className="border-t-2 border-slate-50 pt-3 space-y-3">
          <div className="grid grid-cols-9 gap-1 text-center">
            {round.strokes.map((s, i) => (
              <div key={i} className="bg-slate-50 rounded-lg p-1">
                <div className="text-[9px] font-black text-slate-400">H{i + 1}{pars ? ` p${pars[i]}` : ''}</div>
                <div className="text-sm font-black text-slate-800">{s ?? '–'}</div>
                {scored && <div className="text-[9px] font-black text-emerald-600">{scored.points[i]}</div>}
              </div>
            ))}
          </div>
          <div className="text-xs font-bold text-slate-500">
            Handicap index {round.handicapOverride ?? round.handicapIndex}
            {scored && ` · course handicap ${scored.courseHandicap} · playing handicap ${scored.playingHandicap}`}
            {' · '}{TEE_LABEL[round.tee]}
          </div>
          <div className="flex gap-3">
            <a href={round.cardPhotoUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-black text-blue-600 underline">Your card photo</a>
            {round.igolfScreenshotUrl && (
              <a href={round.igolfScreenshotUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-black text-blue-600 underline">England Golf screenshot</a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
