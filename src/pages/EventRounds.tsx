import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, CheckCircle, ChevronDown, ChevronUp, Clock, Flag, Loader2, LocateFixed,
  MapPin, Plus, Wrench, XCircle,
} from 'lucide-react';
import { Course, EventSettings, Round } from '../types';
import { useCourses } from '../lib/courses';
import { RoundForm } from '../components/rounds/RoundForm';
import { BadgeCase } from '../components/rounds/Badges';
import { ShareButton } from '../components/rounds/ShareButton';
import { useBoards, useProgress } from '../lib/leaderboards';
import { totalsOf } from '../lib/myTotals';
import { emptyHoles } from '../lib/draft';
import { useRoundDraft } from '../lib/roundDraft';
import { subscribeToEventSettings, DEFAULT_EVENT_SETTINGS } from '../lib/eventSettingsService';
import { isCompleteProfile } from '../lib/profile';
import { ROUND_PRICE_GBP } from '../lib/eventPromo';
import { eventWindow, submissionWindowError } from '../lib/roundRules';
import { formatEventDates } from '../lib/eventStage';
import { formatDay } from '../lib/roundsMap';
import { scoreRound } from '../lib/eventScoring';
import { TEE_LABEL, teeForGender, teePars } from '../lib/tees';
import {
  checkInHere, localDay, todayLocal, useMyCheckIns, useMyRounds,
} from '../lib/roundsService';

// My Rounds in the Event Week: check in at the tee, send a card, fix one an
// organiser sent back, and see your own rounds, points and badges.
export function EventRounds({ user, userDoc, participant }: { user: any; userDoc: any; participant: any }) {
  const [settings, setSettings] = useState<EventSettings>(DEFAULT_EVENT_SETTINGS);
  useEffect(() => subscribeToEventSettings(setSettings), []);
  const { rounds, loading } = useMyRounds(user?.uid);
  const { byId } = useCourses();
  const [form, setForm] = useState<'new' | Round | null>(null);
  const [sent, setSent] = useState<{ points: number | null; fixed: boolean } | null>(null);
  const { boards } = useBoards();
  const progress = useProgress(user?.uid);

  const week = eventWindow(settings);
  const complete = isCompleteProfile(userDoc);
  const credits = Math.max(0, (participant?.paidRounds || 0) - (participant?.usedRounds || 0));
  const open = !!week && submissionWindowError(settings, todayLocal(), Date.now()) === null;
  const inGrace = !!week && !open && Date.now() <= week.deadline && todayLocal() > week.endDay;

  const best = totalsOf(rounds, byId, week).best;
  const place = boards.main.find((r) => r.userId === user?.uid)?.position ?? null;
  const toFix = rounds.filter((r) => r.status === 'needs_fix');
  const openForm = (next: 'new' | Round) => { setSent(null); setForm(next); window.scrollTo({ top: 0 }); };

  // One thing at a time: the form has the page to itself.
  if (form && complete && week) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-6 md:py-12">
        <RoundForm
          key={form === 'new' ? 'new' : form.id}
          uid={user.uid}
          userDoc={userDoc}
          settings={settings}
          credits={credits}
          fixing={form === 'new' ? null : form}
          onClose={() => setForm(null)}
          onSent={({ points }) => { setSent({ points, fixed: form !== 'new' }); setForm(null); window.scrollTo({ top: 0 }); }}
        />
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-12 space-y-8">
      <div className="space-y-2">
        <h1 className="text-4xl font-black text-slate-800 tracking-tight">MY <span className="text-emerald-600">ROUNDS</span></h1>
        <p className="text-slate-500 font-medium">
          {week
            ? `Event Week: ${formatEventDates(week.startDay, week.endDay)}. Cards can come in until 48 hours after the last day.`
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

          {sent && rounds.some((r) => r.status === 'submitted') && (
            <div role="status" className="bg-emerald-700 text-white rounded-3xl p-6 space-y-1">
              <p className="text-2xl font-black">{sent.fixed ? 'Sent back. Thank you!' : sent.points !== null ? `Round sent: ${sent.points} points` : 'Round sent'}</p>
              <p className="font-medium text-emerald-50">An organiser checks it next. Once it's approved, come back here to see who you passed.</p>
            </div>
          )}

          {toFix.map((r) => (
            <div key={r.id} className="bg-violet-50 border-2 border-violet-200 rounded-3xl p-5 space-y-3">
              <p className="font-black text-violet-950 text-lg flex items-center gap-2"><Wrench size={18} /> Your round at {r.courseName} needs a fix</p>
              <p className="font-medium text-violet-950">{r.fix?.reason}</p>
              <button type="button" onClick={() => openForm(r)} className="bg-violet-700 text-white px-5 py-3 rounded-xl font-black hover:bg-violet-800">Fix it and send it back</button>
              <p className="text-sm text-violet-900">It doesn't use another credit.</p>
            </div>
          ))}

          {open && !sent?.fixed && (sent || rounds.length > 0) && <PlayAgain credits={credits} />}

          {(open || inGrace) && <StartRound uid={user.uid} onOpen={() => openForm('new')} />}
          {!open && !inGrace && week && (
            <Notice tone="info">
              {todayLocal() < week.startDay
                ? `Rounds open on ${formatDay(week.startDay)}. Until then, make sure your profile is complete and you have a credit.`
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

      {best && (
        <section className="bg-white border-2 border-slate-100 rounded-3xl p-5 space-y-3">
          <h2 className="text-lg font-black text-slate-900">Tell people about it</h2>
          <p className="text-slate-600 font-medium">Make a picture with your place and your best round, {best.points} points, to bring your friends in. It shows your points to whoever you share it with.</p>
          <ShareButton
            details={{ name: userDoc?.name || participant?.name || 'A golfer', place, points: best.points, courseName: byId.get(best.round.courseId)?.name ?? best.round.courseName }}
            className="inline-flex items-center gap-2 bg-slate-900 text-white px-5 py-3 rounded-xl font-black hover:bg-emerald-700 disabled:opacity-50"
          />
        </section>
      )}

      <BadgeCase earned={progress?.badges ?? {}} />
    </div>
  );
}

// Starts a round, or goes back to the one half filled in.
function StartRound({ uid, onOpen }: { uid: string; onOpen: () => void }) {
  const { draft } = useRoundDraft(uid, null);
  const filled = draft ? 18 - emptyHoles(draft.strokes).length : 0;
  const begun = !!draft && (filled > 0 || !!draft.courseId || !!draft.cardPhotoUrl);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full flex items-center justify-center gap-3 bg-slate-900 text-white p-5 rounded-2xl font-black text-lg hover:bg-emerald-700 transition-colors shadow-lg"
    >
      <Plus size={20} />
      <span>
        {begun ? 'Carry on with your round' : 'Start a round'}
        {begun && <span className="block text-sm font-bold text-slate-300">{filled} of 18 holes filled in</span>}
      </span>
    </button>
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-black text-slate-800 uppercase tracking-tight flex items-center gap-2"><LocateFixed size={18} className="shrink-0 text-emerald-600" /> At the first tee?</h2>
          <p className="text-sm text-slate-500 font-medium">One tap records that you're at the course. It's optional, but it helps us check your round.</p>
        </div>
        <button
          onClick={checkIn}
          disabled={busy || !open}
          className="shrink-0 flex items-center justify-center gap-2 bg-emerald-600 text-white px-4 py-3 rounded-2xl font-black text-xs uppercase hover:bg-emerald-700 disabled:opacity-50"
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

const STATUS = {
  submitted: { label: 'Waiting for a check', icon: Clock, className: 'bg-blue-50 text-blue-700' },
  approved: { label: 'Approved', icon: CheckCircle, className: 'bg-emerald-50 text-emerald-700' },
  needs_fix: { label: 'Needs a fix', icon: Wrench, className: 'bg-violet-50 text-violet-800' },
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
          Your best round decides your place, and every round adds to your Points Race total. {credits > 0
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
      <button onClick={() => setOpen((v) => !v)} className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left">
        <div className="min-w-0 max-w-full">
          <div className="font-black text-slate-800 sm:truncate flex items-center gap-1.5"><Flag size={14} className="text-emerald-600 shrink-0" />{round.courseName}</div>
          <div className="text-xs font-bold text-slate-400">{formatDay(round.datePlayed)} · marked by {round.markerName}</div>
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
            {round.rejection.creditReturned ? 'Your credit has been returned, so you can send another round.' : 'The credit for this round was not returned.'}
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
