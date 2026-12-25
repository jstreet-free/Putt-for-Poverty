import { EventSettings } from '../types';
import { londonMidnight } from './eventStage';

// Test Mode (CONTEXT.md): until an admin turns on real payments, the site
// takes no real money. The end date is only a reminder: nothing switches by
// itself when it passes.

export const DEFAULT_TEST_MODE_ENDS = '2027-01-24';

export function inTestMode(settings: EventSettings): boolean {
  return settings.realPayments !== true;
}

export function testModeEnds(settings: EventSettings): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(settings.testModeEnds ?? '') ? settings.testModeEnds! : DEFAULT_TEST_MODE_ENDS;
}

// What the bar says: "Ends 24 January", and how long is left, if any is.
export function testModeCountdown(settings: EventSettings, now: number): { date: string; left: string } | null {
  const day = testModeEnds(settings);
  const ms = londonMidnight(day) - now;
  if (ms <= 0) return null;
  const date = new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  return { date, left: days > 0 ? `${plural(days, 'day')} ${plural(hours, 'hour')}` : `${plural(hours, 'hour')} ${plural(minutes, 'minute')}` };
}
