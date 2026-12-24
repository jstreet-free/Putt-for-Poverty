import type { AppUser, Participant } from '../types';
import { VerificationStatus, verificationStatus } from './profile';

// Everyone an admin can look up (Admin > Participants): every account, plus
// any participant record left without one, so nobody is missing.
export interface PersonRow {
  id: string;
  name: string;
  email: string;
  golfClub: string;
  avatarUrl?: string;
  status: VerificationStatus | 'incomplete';
  suspended: boolean;
  admin: boolean;
  total: number;  // credits, with any waiting for verification
  used: number;
  left: number;
}

export function personRows(users: Map<string, AppUser>, participants: Map<string, Participant>): PersonRow[] {
  const ids = new Set([...users.keys(), ...participants.keys()]);
  return [...ids].map((id) => {
    const user = users.get(id);
    const participant = participants.get(id);
    const total = (participant?.paidRounds ?? 0) + (user?.pendingPaidRounds ?? 0);
    const used = participant?.usedRounds ?? 0;
    return {
      id,
      name: user?.name || participant?.name || '',
      email: user?.email || '',
      golfClub: user?.golfClub || participant?.golfClub || '',
      avatarUrl: user?.avatarUrl || participant?.avatarUrl,
      status: verificationStatus(user),
      suspended: user?.status === 'suspended',
      admin: user?.role === 'admin' || participant?.role === 'admin',
      total,
      used,
      left: Math.max(0, total - used),
    };
  }).sort((a, b) => Number(!a.name) - Number(!b.name) || a.name.localeCompare(b.name) || a.email.localeCompare(b.email));
}

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Every word typed must be somewhere in the name or the email, in any order.
export function searchPeople(rows: PersonRow[], query: string): PersonRow[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    const text = `${plain(r.name)} ${plain(r.email)}`;
    return words.every((w) => text.includes(w));
  });
}
