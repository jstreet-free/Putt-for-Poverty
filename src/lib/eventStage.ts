import { EventDates, eventWindow } from './roundRules';

// Where the Event Week is right now, for the countdown on Home and the strip
// across the top of every page. Pure, so test/eventStage.test.ts can pin
// the clock.
//
//   before   counting down to tee-off: midnight UK time on the first day
//   during   the week itself, until midnight UK time after the last day
//   grace    the Grace Period: rounds can still be submitted
//   closed   submissions are over, results not published yet
//   results  the Published Results are up

export type EventStage = 'unset' | 'before' | 'during' | 'grace' | 'closed' | 'results';

export interface EventTimeline {
  stage: EventStage;
  startDay?: string;     // YYYY-MM-DD
  endDay?: string;
  teeOff?: number;       // ms: midnight UK time on startDay
  playEnds?: number;     // ms: midnight UK time after endDay
  deadline?: number;     // ms: the end of the Grace Period (the server's figure)
  target?: number;       // the moment the current stage counts down to
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const TILES_WITHIN_DAYS = 30;

// The UTC instant of midnight in London at the start of `day` (YYYY-MM-DD),
// whatever the season: 00:00 GMT in winter, 23:00 UTC the day before in
// summer.
export function londonMidnight(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  const asUtc = Date.UTC(y, m - 1, d);
  // London's offset from UTC at that moment (0 or +1h).
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(asUtc));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const londonAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return asUtc - (londonAsUtc - asUtc);
}

function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
}

export function eventTimeline(dates: EventDates | null | undefined, now: number, resultsPublished: boolean): EventTimeline {
  const week = eventWindow(dates);
  if (!week) return { stage: 'unset' };
  const base = {
    startDay: week.startDay,
    endDay: week.endDay,
    teeOff: londonMidnight(week.startDay),
    playEnds: londonMidnight(nextDay(week.endDay)),
    deadline: week.deadline,
  };
  if (resultsPublished) return { ...base, stage: 'results' };
  if (now < base.teeOff) return { ...base, stage: 'before', target: base.teeOff };
  if (now < base.playEnds) return { ...base, stage: 'during', target: base.playEnds };
  if (now < base.deadline) return { ...base, stage: 'grace', target: base.deadline };
  return { ...base, stage: 'closed' };
}

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalMs: number;
}

export function countdownParts(target: number, now: number): CountdownParts {
  const totalMs = Math.max(0, target - now);
  const s = Math.floor(totalMs / 1000);
  return {
    days: Math.floor(s / 86400),
    hours: Math.floor((s % 86400) / 3600),
    minutes: Math.floor((s % 3600) / 60),
    seconds: s % 60,
    totalMs,
  };
}

// Ticking tiles once tee-off is close; plain "45 days to go" before that.
export function showTiles(parts: CountdownParts): boolean {
  return parts.totalMs < TILES_WITHIN_DAYS * DAY_MS;
}

// "Wednesday 23 – Tuesday 29 December 2026", "Tuesday 30 June – Monday 6
// July 2027", "Wednesday 30 December 2026 – Tuesday 5 January 2027", or one
// day on its own.
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function formatEventDates(startDay: string, endDay: string): string {
  const parse = (day: string) => {
    const d = new Date(`${day}T12:00:00Z`);
    return { weekday: WEEKDAYS[d.getUTCDay()], day: d.getUTCDate(), month: MONTHS[d.getUTCMonth()], year: d.getUTCFullYear() };
  };
  const a = parse(startDay), b = parse(endDay);
  const full = (x: typeof a) => `${x.weekday} ${x.day} ${x.month} ${x.year}`;
  if (startDay === endDay) return full(a);
  const left = a.year !== b.year
    ? full(a)
    : a.month !== b.month
      ? `${a.weekday} ${a.day} ${a.month}`
      : `${a.weekday} ${a.day}`;
  return `${left} – ${full(b)}`;
}

// Preview and local builds only: ?testStart=YYYY-MM-DD[&testEnd=YYYY-MM-DD]
// shows the countdown for other dates without touching the database. The
// end defaults to six days after the start (a week). Returns null when the
// switch isn't used or isn't allowed.
export function testDates(search: string, allowed: boolean): EventDates | null {
  if (!allowed) return null;
  const params = new URLSearchParams(search);
  const start = params.get('testStart');
  if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(Date.parse(start))) return null;
  const end = params.get('testEnd');
  const endDay = end && /^\d{4}-\d{2}-\d{2}$/.test(end) && end >= start
    ? end
    : new Date(Date.parse(`${start}T00:00:00Z`) + 6 * DAY_MS).toISOString().slice(0, 10);
  return { startDate: `${start}T00:00:00.000Z`, endDate: `${endDay}T00:00:00.000Z` };
}
