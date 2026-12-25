import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { EventSettings } from '../types';
import { DEFAULT_EVENT_SETTINGS, subscribeToEventSettings } from './eventSettingsService';
import { testDates } from './eventStage';

// What the countdown, the strip and the stats line share: the event
// settings (with the preview-only test dates applied), a ticking clock, and
// the live totals.

// What one Credit costs, for the copy. api/create-checkout-session.ts
// charges it (ROUND_PRICE_PENCE in api/_lib/payments.ts); keep the two in step.
export const ROUND_PRICE_GBP = 20;
export const MAX_ROUNDS_PER_PAYMENT = 50; // the server's limit too
export const DEFAULT_GOAL_GBP = 5000;

// Shown until admins save their own list in Event Settings. Kept general on
// purpose: no claims about what £20 buys until the charity gives us facts.
export const DEFAULT_MOTIVATION_LINES = [
  'Every round you play helps the children of Nechells.',
  "Your handicap doesn't matter. Turning up does.",
  'Only your best round counts, so every extra round is another shot at the top and another £20 for the kids.',
  'One week, any course, all for free@last.',
  "Bring a mate: they can mark your card, and they can sign up too.",
  'A bad day on the course is still a great day for the charity.',
  "Don't just watch: sign up and play your part.",
  'Every card you hand in helps a young person in Birmingham.',
];

export function motivationLines(settings: EventSettings): string[] {
  return (settings.motivationLines ?? DEFAULT_MOTIVATION_LINES).map((l) => l.trim()).filter(Boolean);
}

// ?testStart=YYYY-MM-DD[&testEnd=...] on a preview or local build. Kept for
// the rest of the tab's visit, so it survives clicking around;
// ?testStart=clear turns it off.
const TEST_KEY = 'pfp-test-dates';

function readTestDates(): { startDate: string; endDate: string } | null {
  if (!__TEST_DATES_ALLOWED__ || typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get('testStart') === 'clear') {
    sessionStorage.removeItem(TEST_KEY);
    return null;
  }
  const fromUrl = testDates(window.location.search, true);
  if (fromUrl) {
    sessionStorage.setItem(TEST_KEY, JSON.stringify(fromUrl));
    return fromUrl as { startDate: string; endDate: string };
  }
  try {
    const saved = sessionStorage.getItem(TEST_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

export function useEventSettings(): { settings: EventSettings; testing: boolean; loading: boolean } {
  const [settings, setSettings] = useState<EventSettings>(DEFAULT_EVENT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [test] = useState(readTestDates);
  useEffect(() => subscribeToEventSettings((s) => {
    setSettings(s);
    setLoading(false);
  }), []);
  return {
    settings: test ? { ...settings, ...test, resultsPublishedAt: undefined } : settings,
    testing: !!test,
    loading,
  };
}

// The current time, updated every `ms`.
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export interface EventStats {
  golfers: number;
  clubs: number;
  paid: number;     // £ from real card payments (settings/eventTotals, kept by api/_lib/payments.ts)
  testPaid: number; // £ paid in Test Mode: not money, never part of raised
  raised: number;   // £: card payments plus anything raised elsewhere
  loading: boolean;
}

// Live totals: golfers and clubs from the public participant records (the
// Players List); money only from real card payments, never from credits an
// admin gave by hand.
export function useEventStats(raisedElsewhere = 0): EventStats {
  const [players, setPlayers] = useState({ golfers: 0, clubs: 0, loading: true });
  const [pence, setPence] = useState({ real: 0, test: 0 });
  useEffect(() => onSnapshot(collection(db, 'participants'), (snap) => {
    const clubs = new Set<string>();
    for (const d of snap.docs) {
      const club = String(d.get('golfClub') || '').trim().toLowerCase();
      if (club) clubs.add(club);
    }
    setPlayers({ golfers: snap.size, clubs: clubs.size, loading: false });
  }, () => setPlayers((s) => ({ ...s, loading: false }))), []);
  useEffect(() => onSnapshot(doc(db, 'settings', 'eventTotals'), (snap) => {
    setPence({ real: Number(snap.get('raisedPence')) || 0, test: Number(snap.get('testRaisedPence')) || 0 });
  }, () => setPence({ real: 0, test: 0 })), []);
  const paid = Math.floor(pence.real / 100);
  return {
    golfers: players.golfers,
    clubs: players.clubs,
    paid,
    testPaid: Math.floor(pence.test / 100),
    raised: paid + (Number(raisedElsewhere) || 0),
    loading: players.loading,
  };
}
