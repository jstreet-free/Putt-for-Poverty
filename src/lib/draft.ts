import { Round } from '../types';
import { TeeData, validateTee } from './tees';

// The round a player is filling in: its shape and rules, without saving it
// anywhere (lib/roundDraft.ts does that).

// One hole as typed: '' not filled in, 'x' picked up, otherwise the strokes.
export type HoleEntry = string;
export const PICKED_UP = 'x';

export interface RoundDraft {
  submissionId: string;
  step: number;
  entry: 'holes' | 'card';     // one hole at a time, or the whole card at once
  courseId: string | null;
  datePlayed: string;
  strokes: HoleEntry[];
  details: { slope: string; courseRating: string; strokeIndex: string[] };
  cardPhotoUrl: string;
  igolfScreenshotUrl: string;
  markerName: string;
  markerCdh: string;
  checkInId: string | null;    // null = the day's latest; '' = none
}

export function newDraft(datePlayed: string): RoundDraft {
  return {
    submissionId: crypto.randomUUID(),
    step: 0,
    entry: 'holes',
    courseId: null,
    datePlayed,
    strokes: Array(18).fill(''),
    details: { slope: '', courseRating: '', strokeIndex: Array(18).fill('') },
    cardPhotoUrl: '',
    igolfScreenshotUrl: '',
    markerName: '',
    markerCdh: '',
    checkInId: null,
  };
}

// A round an admin sent back, ready to correct.
export function draftOfRound(round: Round): RoundDraft {
  return {
    ...newDraft(round.datePlayed),
    entry: 'card',
    courseId: round.courseId,
    strokes: round.strokes.map((s) => (s === null ? PICKED_UP : String(s))),
    cardPhotoUrl: round.cardPhotoUrl,
    igolfScreenshotUrl: round.igolfScreenshotUrl ?? '',
    markerName: round.markerName,
    markerCdh: round.markerCdh ?? '',
    checkInId: round.checkIn?.id ?? '',
  };
}

// What the server gets: a hole left empty counts as picked up.
export function strokesOf(entries: HoleEntry[]): (number | null)[] {
  return entries.map((s) => (s === '' || s === PICKED_UP ? null : Number(s)));
}

export function emptyHoles(entries: HoleEntry[]): number[] {
  return entries.flatMap((s, i) => (s === '' ? [i + 1] : []));
}

// The scorecard details as a Tee, or null if they aren't complete and right.
export function detailsAsTee(d: RoundDraft['details'], pars: number[]): TeeData | null {
  const tee: TeeData = {
    strokeIndex: d.strokeIndex.map((s) => Number(s.trim())),
    slope: Number(d.slope.trim()),
    courseRating: Number(d.courseRating.trim()),
  };
  return validateTee(tee, { holes: 18, pars }) === null ? tee : null;
}

export interface Saved { data: string; updatedAt: string } // data '' = finished or thrown away

// The newer of two copies, so a phone left in a bag never brings back a
// round that was finished on another one.
export function newest(a: Saved | null, b: Saved | null): Saved | null {
  if (!a || !b) return a ?? b;
  return b.updatedAt > a.updatedAt ? b : a;
}

export function parseDraft(saved: Saved | null): RoundDraft | null {
  if (!saved?.data) return null;
  try {
    const d = JSON.parse(saved.data);
    if (!d || !Array.isArray(d.strokes) || d.strokes.length !== 18 || typeof d.submissionId !== 'string') return null;
    return { ...newDraft(String(d.datePlayed || '')), ...d };
  } catch {
    return null;
  }
}
