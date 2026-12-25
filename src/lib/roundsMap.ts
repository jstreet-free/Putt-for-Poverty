import type { Round } from '../types';
import type { ReviewedRound } from './eventAdmin';
import { bestRound } from './eventScoring';

// Which submitted rounds the admin Rounds map shows, and where: at the course they were
// played on, or, when that has no location, where the player checked in.

export interface PlayedAt { lat: number; lng: number; from: 'course' | 'checkIn' }

export function playedAt({ round, course }: Pick<ReviewedRound, 'round' | 'course'>): PlayedAt | null {
  if (typeof course?.lat === 'number' && typeof course?.lng === 'number') return { lat: course.lat, lng: course.lng, from: 'course' };
  if (round.checkIn) return { lat: round.checkIn.lat, lng: round.checkIn.lng, from: 'checkIn' };
  return null;
}

const TIERS: Round['status'][] = ['approved', 'submitted', 'needs_fix', 'rejected'];

// The one round that stands for a player: their Best Round, picked as the
// Ranking picks it. Without an approved one, the best (or, unscored, the
// newest) of those waiting for a check, then of those rejected.
export function topRound(rounds: ReviewedRound[]): ReviewedRound | null {
  const best = (list: ReviewedRound[]) =>
    bestRound(list.flatMap((r) => (r.scored ? [{ points: r.scored.points, r }] : [])))?.r;
  for (const status of TIERS) {
    const found = best(rounds.filter((r) => r.round.status === status));
    if (found) return found;
  }
  for (const status of TIERS) {
    const newest = rounds.filter((r) => r.round.status === status)
      .sort((a, b) => b.round.submittedAt.localeCompare(a.round.submittedAt))[0];
    if (newest) return newest;
  }
  return null;
}

// One round per player, plus any an admin pinned and the one being looked at.
export function roundsToShow(rounds: ReviewedRound[], pinned: Set<string>, focusId?: string | null): ReviewedRound[] {
  const byPlayer = new Map<string, ReviewedRound[]>();
  for (const r of rounds) byPlayer.set(r.round.userId, [...(byPlayer.get(r.round.userId) ?? []), r]);
  const top = new Set([...byPlayer.values()].map((list) => topRound(list)?.round.id));
  return rounds.filter((r) => top.has(r.round.id) || pinned.has(r.round.id) || r.round.id === focusId);
}

export interface RoundPin {
  reviewed: ReviewedRound;
  lat: number;
  lng: number;
  slot: number; // this pin's place among those at the same course
  slots: number;
}

export function roundPins(rounds: ReviewedRound[]): { pins: RoundPin[]; unplaced: ReviewedRound[] } {
  const pins: RoundPin[] = [];
  const unplaced: ReviewedRound[] = [];
  const places = new Map<string, RoundPin[]>();
  for (const reviewed of rounds) {
    const at = playedAt(reviewed);
    if (!at) { unplaced.push(reviewed); continue; }
    const pin: RoundPin = { reviewed, lat: at.lat, lng: at.lng, slot: 0, slots: 1 };
    pins.push(pin);
    const place = `${at.lat.toFixed(3)},${at.lng.toFixed(3)}`;
    places.set(place, [...(places.get(place) ?? []), pin]);
  }
  for (const group of places.values()) {
    group.sort((a, b) => a.reviewed.round.id.localeCompare(b.reviewed.round.id)); // steady as rounds come in
    group.forEach((pin, i) => { pin.slot = i; pin.slots = group.length; });
  }
  return { pins, unplaced };
}

// How far, in screen pixels, to move a pin so players at one course don't
// cover each other: rings around the spot, eight to the first.
export function pinOffset(slot: number, slots: number): [number, number] {
  if (slots <= 1) return [0, 0];
  let ring = 1, start = 0;
  while (slot >= start + ring * 8) { start += ring * 8; ring++; }
  const inRing = Math.min(ring * 8, slots - start);
  const angle = (2 * Math.PI * (slot - start)) / inRing - Math.PI;
  const radius = inRing <= 2 && ring === 1 ? 46 : 40 + ring * 50;
  return [Math.round(Math.cos(angle) * radius), Math.round(Math.sin(angle) * radius)];
}

// "2026-12-23" as "23 Dec 2026".
export function formatDay(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
