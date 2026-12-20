import { useEffect, useState } from 'react';

// Client side of the score reminders. The server's rules are in
// api/_lib/notificationPlan.ts; this only decides how things look.

// After this long with no new score a player is shown in amber (and the
// server sends its first reminder). Keep in step with QUIET_MS there.
export const QUIET_MS = 15 * 60 * 1000;

export function toMillis(value: any): number | null {
  if (!value) return null;
  if (typeof value.toMillis === 'function') return value.toMillis();
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
}

// The first hole with no score, or null when the card is complete.
export function firstMissingHole(strokes: Record<string, number> | undefined, holes: number): number | null {
  for (let hole = 1; hole <= holes; hole++) {
    if (!(Number(strokes?.[String(hole)]) > 0)) return hole;
  }
  return null;
}

export function missingHoleList(strokes: Record<string, number> | undefined, holes: number): number[] {
  const out: number[] = [];
  for (let hole = 1; hole <= holes; hole++) if (!(Number(strokes?.[String(hole)]) > 0)) out.push(hole);
  return out;
}

export function formatAgo(ms: number): string {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min ago`;
}

// Re-renders every `everyMs`, for "N min ago" labels.
export function useNow(everyMs = 30000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}
