import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Calendar, Heart, Quote, Users, Flag } from 'lucide-react';
import { EventSettings } from '../types';
import { EventTimeline, countdownParts, eventTimeline, formatEventDates, showTiles } from '../lib/eventStage';
import { DEFAULT_GOAL_GBP, EventStats, motivationLines, useNow } from '../lib/eventPromo';

// The Home hero's countdown (CONTEXT.md: Event Week, Grace Period). The
// dates always show; underneath, what's happening now and how long is
// left, the rotating lines admins edit in Event Settings, and the live
// totals.

const STAGE_COPY: Record<EventTimeline['stage'], { kicker: string; lead?: string }> = {
  unset: { kicker: 'Dates coming soon', lead: 'Sign up now and be ready when we announce the week.' },
  before: { kicker: 'Tees off in', lead: 'Sign up now and be ready on the first tee.' },
  during: { kicker: 'The Event Week is on', lead: 'Get out there: play a round, hand in your card, then play again.' },
  grace: { kicker: 'Last chance to hand in your cards', lead: 'Played during the week? Submit your round before the deadline.' },
  closed: { kicker: 'That\'s a wrap', lead: 'Results coming soon. Thank you to everyone who played.' },
  results: { kicker: 'The results are in', lead: 'Thank you for playing for Nechells.' },
};

export function EventCountdown({ settings, stats }: { settings: EventSettings; stats: EventStats }) {
  const now = useNow();
  const timeline = eventTimeline(settings, now, !!settings.resultsPublishedAt);
  const copy = STAGE_COPY[timeline.stage];
  const parts = timeline.target ? countdownParts(timeline.target, now) : null;
  const lines = motivationLines(settings);

  return (
    <div className="space-y-5">
      {timeline.startDay && timeline.endDay && (
        <div className="inline-flex items-center gap-2 bg-emerald-500/20 backdrop-blur-md border border-emerald-400/30 px-4 py-2 rounded-2xl text-emerald-200 font-black text-sm md:text-base tracking-wide">
          <Calendar size={16} />
          {formatEventDates(timeline.startDay, timeline.endDay)}
        </div>
      )}

      <div className="space-y-2">
        <p className="text-emerald-300 font-black uppercase tracking-[0.2em] text-xs md:text-sm">{copy.kicker}</p>
        {parts && timeline.stage === 'before' && (showTiles(parts) ? <Tiles parts={parts} /> : <BigDays days={parts.days} suffix="days to go" />)}
        {parts && timeline.stage === 'during' && <BigDays days={Math.max(1, Math.ceil(parts.totalMs / 86400000))} suffix={Math.ceil(parts.totalMs / 86400000) <= 1 ? 'day left to play' : 'days left to play'} />}
        {parts && timeline.stage === 'grace' && <Tiles parts={parts} hideDays={parts.days === 0} />}
        {copy.lead && <p className="text-emerald-100/90 font-medium text-base md:text-lg">{copy.lead}</p>}
      </div>

      {lines.length > 0 && <RotatingLine lines={lines} />}

      <Goal raised={stats.raised} goal={settings.goalGbp ?? DEFAULT_GOAL_GBP} />

      {!stats.loading && stats.golfers > 0 && (
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-bold text-emerald-100">
          {stats.golfers > 0 && <span className="flex items-center gap-1.5"><Users size={15} className="text-emerald-300" /> {stats.golfers} golfer{stats.golfers === 1 ? '' : 's'} signed up</span>}
          {stats.clubs > 0 && <span className="flex items-center gap-1.5"><Flag size={15} className="text-emerald-300" /> {stats.clubs} club{stats.clubs === 1 ? '' : 's'}</span>}
        </div>
      )}
    </div>
  );
}

// Real money only: what's been raised, and how much is left to the goal.
function Goal({ raised, goal }: { raised: number; goal: number }) {
  const share = Math.min(1, raised / goal);
  const money = (n: number) => `£${n.toLocaleString('en-GB')}`;
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3 text-emerald-50 font-bold">
        <span className="flex items-center gap-2"><Heart size={18} className="text-orange-400 self-center" fill="currentColor" /> <span><span className="text-2xl font-black text-white tabular-nums">{money(raised)}</span> raised</span></span>
        <span className="text-sm">{raised >= goal ? 'Goal reached. Thank you!' : `Goal ${money(goal)}`}</span>
      </div>
      <div role="progressbar" aria-label="Money raised towards the goal" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(raised, goal)} className="h-3 rounded-full bg-emerald-950/60 overflow-hidden">
        <motion.div initial={{ width: 0 }} animate={{ width: `${share * 100}%` }} transition={{ duration: 1, ease: 'easeOut' }} className="h-full rounded-full bg-orange-400" />
      </div>
    </div>
  );
}

function Tiles({ parts, hideDays }: { parts: ReturnType<typeof countdownParts>; hideDays?: boolean }) {
  const tiles = [
    ...(hideDays ? [] : [{ value: parts.days, label: parts.days === 1 ? 'Day' : 'Days' }]),
    { value: parts.hours, label: 'Hours' },
    { value: parts.minutes, label: 'Mins' },
    { value: parts.seconds, label: 'Secs' },
  ];
  return (
    <div className="flex gap-2 md:gap-3" role="timer" aria-live="off">
      {tiles.map((t) => (
        <div key={t.label} className="w-16 md:w-24 rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 py-2 md:py-3 text-center shadow-lg">
          <div className="text-3xl md:text-5xl font-black tabular-nums leading-none">{String(t.value).padStart(2, '0')}</div>
          <div className="text-[10px] md:text-xs font-black uppercase tracking-widest text-emerald-200 mt-1">{t.label}</div>
        </div>
      ))}
    </div>
  );
}

function BigDays({ days, suffix }: { days: number; suffix: string }) {
  return (
    <div className="flex items-baseline gap-3">
      <span className="text-6xl md:text-7xl font-black tabular-nums leading-none">{days}</span>
      <span className="text-xl md:text-2xl font-black text-emerald-200">{suffix}</span>
    </div>
  );
}

function RotatingLine({ lines }: { lines: string[] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (lines.length < 2) return;
    const id = setInterval(() => setI((n) => (n + 1) % lines.length), 5000);
    return () => clearInterval(id);
  }, [lines.length]);
  const line = lines[i % lines.length];
  return (
    <div className="flex items-start gap-2 min-h-[3.5rem] max-w-xl">
      <Quote size={18} className="text-orange-400 shrink-0 mt-1" fill="currentColor" />
      <AnimatePresence mode="wait">
        <motion.p
          key={line}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.35 }}
          className="text-lg md:text-xl font-bold italic text-white"
        >
          {line}
        </motion.p>
      </AnimatePresence>
    </div>
  );
}
