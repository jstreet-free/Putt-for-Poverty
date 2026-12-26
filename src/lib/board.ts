import type { BadgeId } from './badges';

// What the server writes for the leaderboards, and the sums done on it.

export interface BoardPerson {
  userId: string;
  name: string;
  golfClub: string;
  avatarUrl?: string;
}

export interface MainRow extends BoardPerson { position: number; verified: boolean }
export interface FunRow extends BoardPerson { rounds: number; points: number | null; position: number | null }
export interface Boards { main: MainRow[]; fun: FunRow[]; updatedAt?: string }

export interface Move {
  at: string;
  first: boolean;
  from: number | null;
  to: number;
  passed: (BoardPerson & { position: number })[];
  pointsFrom: number;
  pointsTo: number;
  rounds: number;
  best: number;
  badges: BadgeId[];
}

export interface Progress {
  badges?: Partial<Record<BadgeId, string>>;
  move?: Move | null;
  seenAt?: string;
}

export function unseenMove(p: Progress | null): Move | null {
  return p?.move && p.move.at !== p.seenAt ? p.move : null;
}

// How many more points pass the next player up the Points Race, or null when
// nobody is above. Only the Points Race: on the main one it would give away
// someone's best score.
export function pointsToNext(fun: FunRow[], uid: string, myPoints: number): { points: number; name: string } | null {
  const above = fun
    .filter((r): r is FunRow & { points: number } => r.userId !== uid && r.points !== null && r.points >= myPoints)
    .sort((a, b) => a.points - b.points)[0];
  return above ? { points: above.points - myPoints + 1, name: above.name } : null;
}
