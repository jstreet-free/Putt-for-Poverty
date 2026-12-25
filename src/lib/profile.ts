// Mirror of api/_lib/profile.ts. Duplicated (not imported) because the /api
// functions are bundled separately from the Vite client. Keep the two files
// identical below this header: test/profile.test.ts checks they match.

// A player's Complete Profile and verification status (see CONTEXT.md).

export type Gender = 'male' | 'female';
export type VerificationStatus = 'pending' | 'verified' | 'rejected';

export interface Verification {
  status: VerificationStatus;
  reason?: string;
  handicap?: number;   // the handicap index an admin checked when verifying
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface ProfileLike {
  name?: unknown;
  golfClub?: unknown;
  clubPostcode?: unknown;
  gender?: unknown;
  handicap?: unknown;
  cdhNumber?: unknown;
  membershipProofUrl?: unknown;
  verification?: { status?: unknown; reason?: unknown; handicap?: unknown } | null;
}

// World Handicap System limits for a handicap index.
export const MIN_HANDICAP_INDEX = -10;
export const MAX_HANDICAP_INDEX = 54;

// Changing any of these sends a verified (or rejected) player back to the
// queue: they are what an admin checked.
export const VERIFIED_FIELDS = ['name', 'golfClub', 'clubPostcode', 'cdhNumber', 'membershipProofUrl'] as const;

function filled(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

export function normalisePostcode(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, ' ');
}

// Postcodes worldwide: 3-10 letters, digits, spaces or hyphens, with at
// least one digit. Strict UK checking would shut out players abroad.
export function isValidPostcode(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const p = normalisePostcode(value);
  return /^[A-Z0-9][A-Z0-9 -]{1,8}[A-Z0-9]$/.test(p) && /\d/.test(p);
}

// England Golf CDH numbers are 10 digits; other national bodies differ, so
// accept 5-20 letters and digits and leave the real check to an admin.
export function isValidCdhNumber(value: unknown): boolean {
  return typeof value === 'string' && /^[A-Za-z0-9]{5,20}$/.test(value.trim());
}

export function isValidHandicapIndex(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) &&
    value >= MIN_HANDICAP_INDEX && value <= MAX_HANDICAP_INDEX;
}

export function isGender(value: unknown): value is Gender {
  return value === 'male' || value === 'female';
}

// The parts of a Complete Profile still missing, as labels a player reads.
export function missingProfileFields(p: ProfileLike | null | undefined): string[] {
  const missing: string[] = [];
  if (!filled(p?.name)) missing.push('Full name');
  if (!filled(p?.golfClub)) missing.push('Home club');
  if (!isValidPostcode(p?.clubPostcode)) missing.push('Club postcode');
  if (!isGender(p?.gender)) missing.push('Gender');
  if (!isValidHandicapIndex(p?.handicap)) missing.push('Handicap index');
  if (!isValidCdhNumber(p?.cdhNumber)) missing.push('CDH number');
  if (!filled(p?.membershipProofUrl)) missing.push('Handicap proof');
  return missing;
}

export function isCompleteProfile(p: ProfileLike | null | undefined): boolean {
  return missingProfileFields(p).length === 0;
}

// The handicap index an admin accepted, for a Verified player; null if the
// player isn't verified, or was before this was recorded.
export function verifiedHandicap(p: ProfileLike | null | undefined): number | null {
  const v = p?.verification;
  return v?.status === 'verified' && typeof v.handicap === 'number' ? v.handicap : null;
}

// Where a player stands: 'incomplete' until the profile is complete, then
// 'pending' until an admin verifies or rejects them.
export function verificationStatus(p: ProfileLike | null | undefined): VerificationStatus | 'incomplete' {
  if (!isCompleteProfile(p)) return 'incomplete';
  const status = p?.verification?.status;
  return status === 'verified' || status === 'rejected' ? status : 'pending';
}
