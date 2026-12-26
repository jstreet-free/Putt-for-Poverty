import type { LobbyFormat, TeamStandingRow } from './lib/teamScoring';
import type { Gender, Verification } from './lib/profile';
import type { CourseTees, SuggestedTee, TeeKey } from './lib/tees';

export interface Participant {
  id: string;
  userId: string;
  name: string;
  email?: string;
  role?: 'user' | 'admin';
  golfClub: string;
  course: string;
  handicap: number;
  paidRounds: number;
  usedRounds: number;
  avatarUrl?: string;
  updatedAt: string;
}

export interface Sponsor {
  id: string;
  name: string;
  logo: string;
  tagline: string;
  order: number;
}

export interface ScoreEntry {
  id?: string;
  participantId: string;
  name: string;
  points: number;
  submittedAt: any;
  golfClub: string;
  flagged?: boolean;
  flagReason?: string;
  moderatedAt?: string;
  moderatedBy?: string;
}

export interface AppUser {
  id: string;
  uid?: string;
  name?: string;
  email?: string;
  emailLower?: string;
  role?: 'user' | 'admin';
  status?: 'active' | 'suspended';
  golfClub?: string;            // the Home Club
  clubPostcode?: string;
  clubLat?: number;             // from the postcode, for the admin map
  clubLng?: number;
  gender?: Gender;
  cdhNumber?: string;
  course?: string;
  handicap?: number;            // handicap index
  createdAt?: string;
  updatedAt?: string;
  membershipProofUrl?: string;  // the Handicap Proof
  membershipProofFileName?: string;
  verification?: Verification;
  pendingPaidRounds?: number;
  avatarUrl?: string;
  [key: string]: any;
}

export interface DailyAppStats {
  id: string; // date key, e.g. 2026-09-02
  date: string;
  totalVisits: number;
  uniqueVisitors?: number;
  roleBreakdown: {
    user: number;
    admin: number;
    public: number;
  };
  pageViews?: Record<string, number>;
}

export interface Announcement {
  id: string;
  title: string;
  content: string;
  imageUrl?: string;
  linkUrl?: string;
  linkText?: string;
  createdAt: string;
  createdBy?: string;
  pinned?: boolean;
}

export interface NewsletterSubscriber {
  id: string;
  name: string;
  email: string;
  subscribedAt: string;
}

export interface Newsletter {
  id: string;
  title: string;
  content: string;
  imageUrl?: string;
  linkUrl?: string;
  linkText?: string;
  sentAt: string;
  recipientCount?: number;
}

export interface CommunityNeed {
  id: string;
  title: string;
  category: 'volunteers' | 'sponsorship' | 'equipment' | 'other';
  description: string;
  date: string;
  resolved?: boolean;
}

export interface AdminWarning {
  id: string;
  targetType: 'participant' | 'score' | 'sponsor' | 'general';
  targetId?: string;
  targetName?: string;
  reason: string;
  severity: 'low' | 'medium' | 'high';
  createdAt: string;
  createdBy?: string;
  resolved?: boolean;
}

export type LobbyStatus = 'scheduled' | 'live' | 'finished' | 'expired';

// A course in the Course List (courses/{id}). See CONTEXT.md.
export interface Course {
  id: string;
  name: string;
  holes: 9 | 18;
  pars: number[];   // one per hole, always complete; the men's (yellow tee) pars
  checked: boolean; // an admin has confirmed the pars; false = Unchecked Course
  source: 'map' | 'typed' | 'api';
  postcode?: string;
  tees?: CourseTees; // stroke index, slope and course rating per Tee (lib/tees.ts)
  suggestedTees?: Partial<Record<TeeKey, SuggestedTee>>; // copied by players, waiting for a check
  lat?: number;
  lng?: number;
  addedBy: string;
  addedByName: string;
  createdAt: string;
  checkedBy?: string; // an admin's uid, or 'api' until a person has looked
  apiVersion?: { pars: number[]; tees: CourseTees }; // when the course API disagrees with an Unchecked Course
  checkedAt?: string;
}

// What a lobby or member stores about the course it plays; the pars are
// copied next to it, so later edits to the course don't change a round.
export interface CourseRef {
  id: string;
  name: string;
}

export interface Lobby {
  id: string;
  name: string;
  creatorId: string;
  creatorName: string;
  isClosed: boolean;
  eventDate: any; // Firestore Timestamp
  holes: 9 | 18;
  pars?: number[]; // one per hole; missing on lobbies created before pars existed (treated as all 4s)
  course?: CourseRef | null; // the event's course; missing = no course yet (par 4 everywhere)
  club?: CourseRef | null;   // pre-Course-List name for `course`, on old lobbies
  status: LobbyStatus;
  format?: LobbyFormat; // missing = 'individual' (every lobby before team golf)
  cardCheckEndsAt?: any; // set when the host presses Finish and some cards have gaps: results lock then
  startedAt?: any;
  finishedAt?: any;
  expiresAt: any; // when it should be expired/finished if nobody acts
  createdAt: any;
  updatedAt?: any;
}

export interface LobbyMember {
  id: string; // == userId
  userId: string;
  name: string;
  golfClub?: string;
  avatarUrl?: string;
  joinedAt: any;
  chargeStatus?: 'charged' | 'insufficient_credit' | 'no_participant_record';
  chargedAt?: any;
  // The player's Player Course, when they're not playing the event's course,
  // and its pars. Missing = they play the lobby's course.
  pars?: number[];
  course?: CourseRef | null;
  club?: CourseRef | null;        // pre-Course-List name for `course`
  courseChangedByAdmin?: boolean; // an admin changed it after they'd scored
  teamId?: string | null;         // team events: the player's team
  handicap?: number;              // snapshot taken at Start (override, else profile)
  handicapOverride?: number;      // an admin's figure for this event only
  alertsOn?: boolean;             // pushes can reach them (the host's bell); missing = not known yet
}

// A side in a team event. Created and changed only through POST /api/lobby.
export interface Team {
  id: string;
  name: string;
  createdBy?: string;
  course?: CourseRef | null;      // the Team Course; missing = the event's course
  pars?: number[];
  courseChangedByAdmin?: boolean;
  // Set at Start:
  players?: number;               // how many were charged (played)
  playingHandicap?: number;
  unable?: boolean;               // fewer players than the format needs
}

// The one scorecard a team shares. Any player on the team can enter a hole.
export interface TeamCard {
  id: string; // == teamId
  strokes: Record<string, number>;
  enteredBy: Record<string, string>; // hole -> userId of whoever entered it
  total: number;
  holesPlayed: number;
  updatedAt: any;
}

export interface Scorecard {
  id: string; // == userId
  userId: string;
  name: string;
  avatarUrl?: string;
  strokes: Record<string, number>; // { "1": 4, "2": 5 }
  total: number;
  holesPlayed: number;
  updatedAt: any;
}

export type StandingStatus = 'finished' | 'playing' | 'dnf' | 'not_started';

export interface StandingRow {
  userId: string;
  name: string;
  avatarUrl?: string;
  total: number;        // strokes over the holes played
  holesPlayed: number;
  toPar: number;        // total strokes minus par for the same holes; 0 = "E"
  position: number | null; // null for DNF / not started (no place in the standings)
  status: StandingStatus;
  coursePar?: number;   // only set for a player on their own par: its total
  clubName?: string;    // ...and the club it came from, if known
}

export interface LobbyResult {
  lobbyId: string;
  lobbyName: string;
  eventDate: any;
  startedAt: any;
  finishedAt: any;
  holes: 9 | 18;
  standings: StandingRow[];
  format?: LobbyFormat;
  teamStandings?: TeamStandingRow[];      // net: how a team event is won
  teamStandingsGross?: TeamStandingRow[]; // shown alongside
}

export interface HistoryEntry extends LobbyResult {
  myStatus: StandingStatus | 'spectator';
  myPosition: number | null;
  myTotal: number | null;
  myToPar: number | null; // net, in a team event
  playerCount: number;     // teams, in a team event
  myTeam?: { teamId: string; name: string; grossToPar: number; playingHandicap: number } | null;
}

// Live GPS shared inside a lobby, only while its event is running.
export interface LobbyLocation {
  id: string; // == userId
  userId: string;
  lat: number;
  lng: number;
  updatedAt: any;
}

// An Event Week Round (CONTEXT.md), as /api/rounds writes it. Points are
// never stored: lib/eventScoring.ts works them out from this and the course.
// 'needs_fix' is back with the player to correct.
export type RoundStatus = 'submitted' | 'needs_fix' | 'approved' | 'rejected';

export interface Round {
  id: string;
  userId: string;
  playerName: string;
  courseId: string;
  courseName: string;
  tee: TeeKey;
  datePlayed: string;              // YYYY-MM-DD
  strokes: (number | null)[];      // 18 holes; null = picked up
  cardPhotoUrl: string;
  markerName: string;
  markerCdh?: string;
  igolfScreenshotUrl?: string;
  checkIn?: { id: string; lat: number; lng: number; at: string };
  handicapIndex: number;           // snapshot when submitted
  verifiedHandicap?: number;       // what an admin had accepted by then
  handicapOverride?: number;       // an admin's figure for this round
  status: RoundStatus;
  rejection?: { reason: string; creditReturned: boolean };
  fix?: { reason: string; at: string };  // while the status is needs_fix
  fixes?: RoundFix[];              // what it said before each correction
  submittedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface RoundFix {
  reason: string;
  sentBackAt: string;
  before: { courseName: string; datePlayed: string; strokes: (number | null)[]; markerName: string; cardPhotoUrl: string };
}

export interface CheckIn {
  id: string;
  userId: string;
  lat: number;
  lng: number;
  accuracy?: number;
  at: string;                      // ISO, from the server's clock
  roundId?: string;                // set once a round uses it
}

// The Published Results (CONTEXT.md): the final Ranking of Verified players
// with an Approved Round, written once by the server when an admin
// publishes. The only place anyone but admins sees points.
export interface PublishedResultRow {
  position: number;
  countback: boolean;      // the place was decided on countback
  userId: string;
  name: string;
  golfClub: string;
  avatarUrl?: string;
  points: number;          // Best Round, Stableford
}

export interface PublishedResults {
  publishedAt: string;
  rows: PublishedResultRow[];
}

export interface EventSettings {
  dateLabel?: string;            // old hand-typed badge text; no longer shown
  motivationLines?: string[];    // rotate under the countdown; unset = the starter lines
  raisedElsewhere?: number;      // £ raised outside the app, added to the total
  startDate?: string;
  endDate?: string; 
  goalGbp?: number;              // the total the event aims for; unset = £5,000
  realPayments?: boolean;        // false or missing = Test Mode, no real money
  testModeEnds?: string;         // YYYY-MM-DD shown on the Test Mode bar; a reminder only
  resultsPublishedAt?: string;  // set by /api/rounds when an admin publishes
  updatedAt?: string;
  updatedBy?: string;
}