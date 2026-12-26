// Firestore security rules tests for the lobby rework.
//
// Run with the Firestore emulator (see README note at the bottom of this
// file, or docs/LOBBIES.md, for the exact command).
//
// Uses Node's built-in test runner (node:test) rather than a new test
// framework dependency — this project has none currently.

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from '@firebase/rules-unit-testing';
import {
  doc, setDoc, deleteDoc, deleteField, getDoc, updateDoc, serverTimestamp, Timestamp,
} from 'firebase/firestore';

const PROJECT_ID = 'putt-for-poverty-rules-test';

let testEnv;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

after(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

const HOST = 'host-uid';
const PLAYER = 'player-uid';
const OUTSIDER = 'outsider-uid';

async function seed(fixture) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await fixture(db);
  });
}

async function seedLiveLobbyWithChargedMember() {
  await seed(async (db) => {
    await setDoc(doc(db, 'lobbies/lobby1'), {
      name: 'Test Lobby',
      creatorId: HOST,
      creatorName: 'Host',
      isClosed: false,
      eventDate: Timestamp.now(),
      holes: 9,
      status: 'live',
      startedAt: Timestamp.now(),
      expiresAt: Timestamp.fromMillis(Date.now() + 12 * 60 * 60 * 1000),
      createdAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'lobbies/lobby1/members/' + PLAYER), {
      userId: PLAYER,
      name: 'Player',
      joinedAt: Timestamp.now(),
      chargeStatus: 'charged',
    });
    await setDoc(doc(db, 'lobbies/lobby1/members/' + HOST), {
      userId: HOST,
      name: 'Host',
      joinedAt: Timestamp.now(),
      chargeStatus: 'charged',
    });
  });
}

test('a member cannot leave a live lobby', async () => {
  await seedLiveLobbyWithChargedMember();
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(deleteDoc(doc(asPlayer, 'lobbies/lobby1/members/' + PLAYER)));
});

test('a member CAN leave a scheduled lobby (control)', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'lobbies/lobby2'), {
      name: 'Scheduled Lobby', creatorId: HOST, creatorName: 'Host', isClosed: false,
      eventDate: Timestamp.fromMillis(Date.now() + 60 * 60 * 1000), holes: 9, status: 'scheduled',
      expiresAt: Timestamp.fromMillis(Date.now() + 13 * 60 * 60 * 1000), createdAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'lobbies/lobby2/members/' + PLAYER), {
      userId: PLAYER, name: 'Player', joinedAt: Timestamp.now(),
    });
  });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertSucceeds(deleteDoc(doc(asPlayer, 'lobbies/lobby2/members/' + PLAYER)));
});

test('a non-member cannot read locations', async () => {
  await seedLiveLobbyWithChargedMember();
  await seed(async (db) => {
    await setDoc(doc(db, 'lobbies/lobby1/locations/' + PLAYER), {
      userId: PLAYER, lat: 51.5, lng: -0.1, updatedAt: Timestamp.now(),
    });
  });
  const asOutsider = testEnv.authenticatedContext(OUTSIDER).firestore();
  await assertFails(getDoc(doc(asOutsider, 'lobbies/lobby1/locations/' + PLAYER)));
});

test('a lobby member CAN read locations (control)', async () => {
  await seedLiveLobbyWithChargedMember();
  await seed(async (db) => {
    await setDoc(doc(db, 'lobbies/lobby1/locations/' + PLAYER), {
      userId: PLAYER, lat: 51.5, lng: -0.1, updatedAt: Timestamp.now(),
    });
  });
  const asHost = testEnv.authenticatedContext(HOST).firestore();
  await assertSucceeds(getDoc(doc(asHost, 'lobbies/lobby1/locations/' + PLAYER)));
});

test('a spectator (insufficient_credit) cannot write a scorecard', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'lobbies/lobby3'), {
      name: 'Live Lobby', creatorId: HOST, creatorName: 'Host', isClosed: false,
      eventDate: Timestamp.now(), holes: 9, status: 'live', startedAt: Timestamp.now(),
      expiresAt: Timestamp.fromMillis(Date.now() + 12 * 60 * 60 * 1000), createdAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'lobbies/lobby3/members/' + PLAYER), {
      userId: PLAYER, name: 'Player', joinedAt: Timestamp.now(), chargeStatus: 'insufficient_credit',
    });
  });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(setDoc(doc(asPlayer, 'lobbies/lobby3/scorecards/' + PLAYER), {
    userId: PLAYER, name: 'Player', strokes: { '1': 4 }, total: 4, holesPlayed: 1, updatedAt: serverTimestamp(),
  }));
});

test('a charged member CAN write a scorecard (control)', async () => {
  await seedLiveLobbyWithChargedMember();
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertSucceeds(setDoc(doc(asPlayer, 'lobbies/lobby1/scorecards/' + PLAYER), {
    userId: PLAYER, name: 'Player', strokes: { '1': 4 }, total: 4, holesPlayed: 1, updatedAt: serverTimestamp(),
  }));
});

test('a client cannot set a lobby\'s status directly', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'lobbies/lobby4'), {
      name: 'Scheduled Lobby', creatorId: HOST, creatorName: 'Host', isClosed: false,
      eventDate: Timestamp.fromMillis(Date.now() + 60 * 60 * 1000), holes: 9, status: 'scheduled',
      expiresAt: Timestamp.fromMillis(Date.now() + 13 * 60 * 60 * 1000), createdAt: Timestamp.now(),
    });
  });
  const asHost = testEnv.authenticatedContext(HOST).firestore();
  await assertFails(updateDoc(doc(asHost, 'lobbies/lobby4'), { status: 'live' }));
});

test('a client cannot create a lobby directly (server-only)', async () => {
  const asHost = testEnv.authenticatedContext(HOST).firestore();
  await assertFails(setDoc(doc(asHost, 'lobbies/lobby5'), {
    name: 'Direct Write', creatorId: HOST, creatorName: 'Host', isClosed: false,
    eventDate: Timestamp.fromMillis(Date.now() + 60 * 60 * 1000), holes: 9, status: 'scheduled',
    expiresAt: Timestamp.fromMillis(Date.now() + 13 * 60 * 60 * 1000), createdAt: Timestamp.now(),
  }));
});

test('a client cannot change usedRounds on their own participant doc', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'participants/' + PLAYER), {
      userId: PLAYER, name: 'Player', golfClub: 'Test Club', handicap: 18, paidRounds: 5, usedRounds: 0,
    });
  });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(updateDoc(doc(asPlayer, 'participants/' + PLAYER), {
    usedRounds: 1, updatedAt: new Date().toISOString(),
  }));
});

test('a client cannot set their own leaderboard score', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'participants/' + PLAYER), {
      userId: PLAYER, name: 'Player', golfClub: 'Test Club', handicap: 18, paidRounds: 5, usedRounds: 1,
    });
  });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(updateDoc(doc(asPlayer, 'participants/' + PLAYER), {
    score: 42, updatedAt: new Date().toISOString(),
  }));
});

test('a client cannot put private details on their public participant doc', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'participants/' + PLAYER), {
      userId: PLAYER, name: 'Player', golfClub: 'Test Club', handicap: 18, paidRounds: 5, usedRounds: 1,
    });
  });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(updateDoc(doc(asPlayer, 'participants/' + PLAYER), {
    email: 'me@example.com', updatedAt: new Date().toISOString(),
  }));
});

test('a client CAN update their own public profile fields (control)', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'participants/' + PLAYER), {
      userId: PLAYER, name: 'Player', golfClub: 'Test Club', handicap: 18, paidRounds: 5, usedRounds: 1,
    });
  });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertSucceeds(updateDoc(doc(asPlayer, 'participants/' + PLAYER), {
    name: 'New Name', handicap: 12, updatedAt: new Date().toISOString(),
  }));
});

test('a signed-in player cannot submit a leaderboard score', async () => {
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(setDoc(doc(asPlayer, 'scores/s1'), {
    participantId: PLAYER, name: 'Player', points: 100, golfClub: 'Test Club', submittedAt: serverTimestamp(),
  }));
});

test('a new user cannot create their own users doc as an admin', async () => {
  const asNew = testEnv.authenticatedContext('newcomer').firestore();
  await assertFails(setDoc(doc(asNew, 'users/newcomer'), { uid: 'newcomer', role: 'admin' }));
});

test('a new user CAN create their own users doc as a user (control)', async () => {
  const asNew = testEnv.authenticatedContext('newcomer').firestore();
  await assertSucceeds(setDoc(doc(asNew, 'users/newcomer'), { uid: 'newcomer', role: 'user' }));
});

test('a user cannot give themselves pending paid rounds', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'users/' + PLAYER), { uid: PLAYER, role: 'user' });
  });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(updateDoc(doc(asPlayer, 'users/' + PLAYER), { pendingPaidRounds: 5 }));
});

test('the organiser email is not admin until it is verified', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'users/' + PLAYER), { uid: PLAYER, role: 'user' });
  });
  const unverified = testEnv.authenticatedContext('claimer', { email: 'jstreet@freeatlast.st', email_verified: false }).firestore();
  await assertFails(getDoc(doc(unverified, 'users/' + PLAYER)));
  const verified = testEnv.authenticatedContext('organiser', { email: 'jstreet@freeatlast.st', email_verified: true }).firestore();
  await assertSucceeds(getDoc(doc(verified, 'users/' + PLAYER)));
});

test('a visitor cannot inflate the visit counter', async () => {
  const anon = testEnv.unauthenticatedContext().firestore();
  await assertFails(setDoc(doc(anon, 'dailyAppStats/2026-12-14'), { date: '2026-12-14', totalVisits: 999999 }));
  await assertSucceeds(setDoc(doc(anon, 'dailyAppStats/2026-12-14'), { date: '2026-12-14', totalVisits: 1 }));
});

const COURSE = { name: 'Test Course', holes: 9, pars: [4, 4, 3, 5, 4, 4, 3, 5, 4], checked: false, source: 'typed', addedBy: PLAYER, addedByName: 'Player', createdAt: '2026-12-15' };

test('anyone can read the Course List', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'courses/c1'), COURSE); });
  await assertSucceeds(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'courses/c1')));
});

test('a player cannot add, check or edit a course directly', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'courses/c1'), COURSE); });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(setDoc(doc(asPlayer, 'courses/c2'), COURSE));
  await assertFails(updateDoc(doc(asPlayer, 'courses/c1'), { checked: true }));
  await assertFails(deleteDoc(doc(asPlayer, 'courses/c1')));
});

test('an admin CAN check and edit a course (control)', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'courses/c1'), COURSE);
    await setDoc(doc(db, 'users/boss'), { uid: 'boss', role: 'admin' });
  });
  const asAdmin = testEnv.authenticatedContext('boss').firestore();
  await assertSucceeds(updateDoc(doc(asAdmin, 'courses/c1'), { checked: true, pars: [4, 4, 4, 4, 4, 4, 4, 4, 4] }));
  await assertFails(updateDoc(doc(asAdmin, 'courses/c1'), { pars: [4, 4] })); // pars must match the holes
});

test("the course API's saved answers are the server's: admins read, nobody writes", async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'courseApi/usage'), { used: 3, remaining: 197 });
    await setDoc(doc(db, 'users/boss'), { uid: 'boss', role: 'admin' });
  });
  const asAdmin = testEnv.authenticatedContext('boss').firestore(), asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertSucceeds(getDoc(doc(asAdmin, 'courseApi/usage')));
  await assertFails(setDoc(doc(asAdmin, 'courseApi/usage'), { remaining: 9999 }));
  await assertFails(getDoc(doc(asPlayer, 'courseApi/usage')));
  await assertFails(setDoc(doc(asPlayer, 'courseApi/player-' + PLAYER), { count: 0 }));
});

test('a signed-in user CAN register their device for push (control)', async () => {
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertSucceeds(setDoc(doc(asPlayer, 'pushTokens/device-token'), {
    uid: PLAYER, updatedAt: serverTimestamp(),
  }));
});

test('a device passes to whoever signs in on it next', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'pushTokens/device-token'), { uid: PLAYER, updatedAt: Timestamp.now() });
  });
  const asHost = testEnv.authenticatedContext(HOST).firestore();
  await assertSucceeds(setDoc(doc(asHost, 'pushTokens/device-token'), {
    uid: HOST, updatedAt: serverTimestamp(),
  }));
});

test('a client cannot register a device under someone else', async () => {
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(setDoc(doc(asPlayer, 'pushTokens/device-token'), {
    uid: HOST, updatedAt: serverTimestamp(),
  }));
});

test('a logged-out visitor cannot register a device', async () => {
  const asVisitor = testEnv.unauthenticatedContext().firestore();
  await assertFails(setDoc(doc(asVisitor, 'pushTokens/device-token'), {
    uid: PLAYER, updatedAt: serverTimestamp(),
  }));
});

test('clients cannot read push tokens, even their own', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'pushTokens/device-token'), { uid: PLAYER, updatedAt: Timestamp.now() });
  });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(getDoc(doc(asPlayer, 'pushTokens/device-token')));
});

test('clients cannot read the lobby notification state', async () => {
  await seedLiveLobbyWithChargedMember();
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(getDoc(doc(asPlayer, 'lobbies/lobby1/notifications/state')));
});

// --- Team events ---------------------------------------------------------

async function seedLiveTeamLobby() {
  await seedLiveLobbyWithChargedMember();
  await seed(async (db) => {
    await updateDoc(doc(db, 'lobbies/lobby1'), { format: 'scramble' });
    await updateDoc(doc(db, 'lobbies/lobby1/members/' + PLAYER), { teamId: 'teamA' });
    await updateDoc(doc(db, 'lobbies/lobby1/members/' + HOST), { teamId: 'teamB' });
    await setDoc(doc(db, 'lobbies/lobby1/teams/teamA'), { name: 'Team A', playingHandicap: 3, unable: false });
    await setDoc(doc(db, 'lobbies/lobby1/teams/teamB'), { name: 'Team B', playingHandicap: 0, unable: true });
  });
}

function teamCard(uid, strokes = { 1: 4 }) {
  return {
    strokes,
    enteredBy: Object.fromEntries(Object.keys(strokes).map((h) => [h, uid])),
    total: Object.values(strokes).reduce((a, b) => a + b, 0),
    holesPlayed: Object.keys(strokes).length,
    updatedAt: serverTimestamp(),
  };
}

test('a team member CAN enter their team score (control)', async () => {
  await seedLiveTeamLobby();
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertSucceeds(setDoc(doc(asPlayer, 'lobbies/lobby1/teamCards/teamA'), teamCard(PLAYER)));
});

test('a player cannot enter another team\'s score', async () => {
  await seedLiveTeamLobby();
  await seed(async (db) => {
    await setDoc(doc(db, 'lobbies/lobby1/teams/teamC'), { name: 'Team C', unable: false });
  });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(setDoc(doc(asPlayer, 'lobbies/lobby1/teamCards/teamC'), teamCard(PLAYER)));
});

test('a team too small to play cannot enter a score', async () => {
  await seedLiveTeamLobby();
  const asHost = testEnv.authenticatedContext(HOST).firestore();
  await assertFails(setDoc(doc(asHost, 'lobbies/lobby1/teamCards/teamB'), teamCard(HOST)));
});

test('a team card cannot hold more holes than the event', async () => {
  await seedLiveTeamLobby();
  const strokes = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i + 1), 4]));
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(setDoc(doc(asPlayer, 'lobbies/lobby1/teamCards/teamA'), teamCard(PLAYER, strokes)));
});

test('a team card cannot carry extra fields', async () => {
  await seedLiveTeamLobby();
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(setDoc(doc(asPlayer, 'lobbies/lobby1/teamCards/teamA'), { ...teamCard(PLAYER), playingHandicap: 40 }));
});

test('players cannot create or edit teams directly', async () => {
  await seedLiveTeamLobby();
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(updateDoc(doc(asPlayer, 'lobbies/lobby1/teams/teamA'), { playingHandicap: 30 }));
  await assertFails(setDoc(doc(asPlayer, 'lobbies/lobby1/teams/teamZ'), { name: 'Mine' }));
});

test('an outsider cannot read team cards', async () => {
  await seedLiveTeamLobby();
  const asOutsider = testEnv.authenticatedContext(OUTSIDER).firestore();
  await assertFails(getDoc(doc(asOutsider, 'lobbies/lobby1/teamCards/teamA')));
});

// To run these tests locally:
//   1. npx firebase-tools emulators:start --only firestore
//   2. In another terminal: node --test test/firestore-rules.test.mjs
// Or in one step:
//   npx firebase-tools emulators:exec --only firestore "node --test test/firestore-rules.test.mjs"

// --- Verification (Event Week) ---

const VERIFIED_PLAYER = {
  uid: PLAYER, role: 'user', name: 'Player', golfClub: 'Test Club', clubPostcode: 'B76 9PR',
  gender: 'male', handicap: 18, cdhNumber: '1012345678', membershipProofUrl: 'https://example.test/p.png',
  verification: { status: 'verified', reviewedBy: 'admin-uid', reviewedAt: '2027-06-01T00:00:00.000Z' },
};

test('a player cannot verify themselves', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'users/' + PLAYER), { ...VERIFIED_PLAYER, verification: { status: 'pending' } }); });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(updateDoc(doc(asPlayer, 'users/' + PLAYER), { verification: { status: 'verified' } }));
});

test('a new user cannot create their users doc already verified', async () => {
  const asNew = testEnv.authenticatedContext('newcomer').firestore();
  await assertFails(setDoc(doc(asNew, 'users/newcomer'), { uid: 'newcomer', verification: { status: 'verified' } }));
});

test('a rejected player cannot clear the rejection without changing anything', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'users/' + PLAYER), { ...VERIFIED_PLAYER, verification: { status: 'rejected', reason: 'Blurry' } }); });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(updateDoc(doc(asPlayer, 'users/' + PLAYER), { verification: { status: 'verified' } }));
});

test('a verified player cannot change their CDH number and stay verified', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'users/' + PLAYER), VERIFIED_PLAYER); });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(updateDoc(doc(asPlayer, 'users/' + PLAYER), { cdhNumber: '9999999999' }));
});

test('a verified player cannot swap their proof and stay verified', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'users/' + PLAYER), VERIFIED_PLAYER); });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(updateDoc(doc(asPlayer, 'users/' + PLAYER), { membershipProofUrl: 'https://example.test/other.png' }));
});

test('a verified player CAN change their CDH number by going back to the queue (control)', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'users/' + PLAYER), VERIFIED_PLAYER); });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertSucceeds(updateDoc(doc(asPlayer, 'users/' + PLAYER), { cdhNumber: '9999999999', verification: { status: 'pending' } }));
});

test('a verified player CAN change their handicap and stay verified (control)', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'users/' + PLAYER), VERIFIED_PLAYER); });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertSucceeds(updateDoc(doc(asPlayer, 'users/' + PLAYER), { handicap: 16.2 }));
});

test('a player cannot set a gender outside the two tee sets', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'users/' + PLAYER), VERIFIED_PLAYER); });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(updateDoc(doc(asPlayer, 'users/' + PLAYER), { gender: 'other-tees' }));
});

test('an admin CAN verify and reject a player (control)', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'users/admin-uid'), { uid: 'admin-uid', role: 'admin' });
    await setDoc(doc(db, 'users/' + PLAYER), { ...VERIFIED_PLAYER, verification: { status: 'pending' } });
  });
  const asAdmin = testEnv.authenticatedContext('admin-uid').firestore();
  await assertSucceeds(updateDoc(doc(asAdmin, 'users/' + PLAYER), { verification: { status: 'verified', reviewedBy: 'admin-uid' } }));
  await assertSucceeds(updateDoc(doc(asAdmin, 'users/' + PLAYER), { verification: { status: 'rejected', reason: 'No CDH match' } }));
});

// --- Course Tees (Event Week) ---

const PARS_18 = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const SI_18 = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 2, 16, 12, 4, 14, 18, 6, 10];
const COURSE_18 = { ...COURSE, holes: 18, pars: PARS_18, checked: true };
const MEN_TEE = { strokeIndex: SI_18, slope: 128, courseRating: 70.4 };

async function asCourseAdmin() {
  await seed(async (db) => {
    await setDoc(doc(db, 'courses/c18'), COURSE_18);
    await setDoc(doc(db, 'users/boss'), { uid: 'boss', role: 'admin' });
  });
  return testEnv.authenticatedContext('boss').firestore();
}

test('an admin CAN add tees and a postcode to a course (control)', async () => {
  const asAdmin = await asCourseAdmin();
  await assertSucceeds(updateDoc(doc(asAdmin, 'courses/c18'), {
    postcode: 'B76 9PR',
    tees: { men: MEN_TEE, women: { ...MEN_TEE, pars: PARS_18, slope: 131, courseRating: 74.1 } },
  }));
});

test('a tee needs a stroke index for every hole', async () => {
  const asAdmin = await asCourseAdmin();
  await assertFails(updateDoc(doc(asAdmin, 'courses/c18'), { tees: { men: { ...MEN_TEE, strokeIndex: SI_18.slice(0, 9) } } }));
});

test('a tee slope must be a whole number from 55 to 155', async () => {
  const asAdmin = await asCourseAdmin();
  await assertFails(updateDoc(doc(asAdmin, 'courses/c18'), { tees: { men: { ...MEN_TEE, slope: 200 } } }));
  await assertFails(updateDoc(doc(asAdmin, 'courses/c18'), { tees: { men: { ...MEN_TEE, slope: 128.5 } } }));
});

test('only men\'s and women\'s tees, with no extra fields', async () => {
  const asAdmin = await asCourseAdmin();
  await assertFails(updateDoc(doc(asAdmin, 'courses/c18'), { tees: { white: MEN_TEE } }));
  await assertFails(updateDoc(doc(asAdmin, 'courses/c18'), { tees: { men: { ...MEN_TEE, note: 'x' } } }));
});

// --- Rounds and Check-ins (Event Week) ---

const ROUND = { userId: PLAYER, courseId: 'c1', datePlayed: '2027-07-06', strokes: Array(18).fill(5), status: 'submitted' };

test('a player can read their own round', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'rounds/r1'), ROUND); });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertSucceeds(getDoc(doc(asPlayer, 'rounds/r1')));
});

test('a player cannot read anyone else\'s round', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'rounds/r1'), ROUND); });
  const asOutsider = testEnv.authenticatedContext(OUTSIDER).firestore();
  await assertFails(getDoc(doc(asOutsider, 'rounds/r1')));
  await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'rounds/r1')));
});

test('a player cannot write a round, even their own', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'rounds/r1'), ROUND); });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(setDoc(doc(asPlayer, 'rounds/r2'), ROUND));
  await assertFails(updateDoc(doc(asPlayer, 'rounds/r1'), { status: 'approved' }));
});

test('an admin CAN read any round (control)', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'rounds/r1'), ROUND);
    await setDoc(doc(db, 'users/boss'), { uid: 'boss', role: 'admin' });
  });
  await assertSucceeds(getDoc(doc(testEnv.authenticatedContext('boss').firestore(), 'rounds/r1')));
});

test('a player CAN check in with the server\'s time (control)', async () => {
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertSucceeds(setDoc(doc(asPlayer, 'checkIns/k1'), { userId: PLAYER, lat: 52.56, lng: -1.73, accuracy: 12, at: serverTimestamp() }));
});

test('a check-in cannot be backdated or made for someone else', async () => {
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(setDoc(doc(asPlayer, 'checkIns/k1'), { userId: PLAYER, lat: 52.56, lng: -1.73, at: Timestamp.fromMillis(Date.now() - 86400000) }));
  await assertFails(setDoc(doc(asPlayer, 'checkIns/k2'), { userId: OUTSIDER, lat: 52.56, lng: -1.73, at: serverTimestamp() }));
});

test('a check-in cannot be pre-linked to a round or edited later', async () => {
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(setDoc(doc(asPlayer, 'checkIns/k1'), { userId: PLAYER, lat: 52.56, lng: -1.73, at: serverTimestamp(), roundId: 'r1' }));
  await seed(async (db) => { await setDoc(doc(db, 'checkIns/k3'), { userId: PLAYER, lat: 1, lng: 1, at: Timestamp.now() }); });
  await assertFails(updateDoc(doc(asPlayer, 'checkIns/k3'), { lat: 52.56 }));
});

test('nobody else can read a player\'s check-ins', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'checkIns/k3'), { userId: PLAYER, lat: 1, lng: 1, at: Timestamp.now() }); });
  await assertFails(getDoc(doc(testEnv.authenticatedContext(OUTSIDER).firestore(), 'checkIns/k3')));
});

// --- Hidden points (Event Week) ---

test('anyone can read the Published Results, nobody can write them from a browser', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'publishedResults/eventWeek'), { publishedAt: '2027-07-14', rows: [] });
    await setDoc(doc(db, 'users/boss'), { uid: 'boss', role: 'admin' });
  });
  await assertSucceeds(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'publishedResults/eventWeek')));
  await assertFails(setDoc(doc(testEnv.authenticatedContext('boss').firestore(), 'publishedResults/eventWeek'), { rows: [] }));
});

test('old score records are no longer public', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'scores/s1'), { participantId: PLAYER, points: 40 }); });
  await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'scores/s1')));
  await assertFails(getDoc(doc(testEnv.authenticatedContext(PLAYER).firestore(), 'scores/s1')));
});

test('not even an admin can put a score on a participant record', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'users/boss'), { uid: 'boss', role: 'admin' });
    await setDoc(doc(db, 'participants/' + PLAYER), { userId: PLAYER, name: 'Player', golfClub: 'Club', handicap: 18, paidRounds: 1, usedRounds: 0 });
  });
  const asAdmin = testEnv.authenticatedContext('boss').firestore();
  await assertFails(updateDoc(doc(asAdmin, 'participants/' + PLAYER), { score: 42 }));
  await assertFails(setDoc(doc(asAdmin, 'participants/new'), { userId: 'new', name: 'N', golfClub: 'C', handicap: 1, score: 3 }));
  await assertSucceeds(updateDoc(doc(asAdmin, 'participants/' + PLAYER), { paidRounds: 2 }));
});

test('an admin CAN still edit an old record that has a score, but not the score', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'users/boss'), { uid: 'boss', role: 'admin' });
    await setDoc(doc(db, 'participants/' + PLAYER), { userId: PLAYER, name: 'Player', golfClub: 'Club', handicap: 18, paidRounds: 1, usedRounds: 0, score: 30 });
  });
  const asAdmin = testEnv.authenticatedContext('boss').firestore();
  await assertSucceeds(updateDoc(doc(asAdmin, 'participants/' + PLAYER), { paidRounds: 2 }));
  await assertFails(updateDoc(doc(asAdmin, 'participants/' + PLAYER), { score: 44 }));
});

test('admin notes are for admins only', async () => {
  await seed(async (db) => {
    await setDoc(doc(db, 'users/boss'), { uid: 'boss', role: 'admin' });
    await setDoc(doc(db, 'adminNotes/' + PLAYER), { text: 'Called the club', updatedBy: 'boss', updatedAt: 'x' });
  });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertFails(getDoc(doc(asPlayer, 'adminNotes/' + PLAYER)));
  await assertFails(setDoc(doc(asPlayer, 'adminNotes/' + PLAYER), { text: 'all fine' }));
  await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'adminNotes/' + PLAYER)));

  const asAdmin = testEnv.authenticatedContext('boss').firestore();
  await assertSucceeds(getDoc(doc(asAdmin, 'adminNotes/' + PLAYER)));
  await assertSucceeds(setDoc(doc(asAdmin, 'adminNotes/' + PLAYER), { text: 'Membership confirmed', updatedBy: 'boss', updatedAt: 'y' }));
});

// --- v2: leaderboards, drafts, locations, course deletion ---

const PUBLIC_PLAYER = { userId: PLAYER, name: 'Player', golfClub: 'Club', handicap: 18, paidRounds: 1, usedRounds: 0, role: 'user' };

async function seedAdmin() {
  await seed(async (db) => {
    await setDoc(doc(db, 'users/admin-uid'), { role: 'admin' });
    await setDoc(doc(db, 'participants/' + PLAYER), PUBLIC_PLAYER);
  });
  return testEnv.authenticatedContext('admin-uid').firestore();
}

test('anyone can read the leaderboards; no one can write them, or see what they come from', async () => {
  const asAdmin = await seedAdmin();
  await seed(async (db) => {
    await setDoc(doc(db, 'leaderboards/current'), { main: [], fun: [] });
    await setDoc(doc(db, 'boardState/current'), { standings: {} });
  });
  const visitor = testEnv.unauthenticatedContext().firestore();
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertSucceeds(getDoc(doc(visitor, 'leaderboards/current')));
  await assertFails(setDoc(doc(asPlayer, 'leaderboards/current'), { main: [] }));
  await assertFails(setDoc(doc(asAdmin, 'leaderboards/current'), { main: [] }));
  await assertFails(getDoc(doc(asPlayer, 'boardState/current')));
});

test('a player reads their own progress and can only say what they have seen', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'playerProgress/' + PLAYER), { badges: {}, move: { at: 'T1' } }); });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertSucceeds(getDoc(doc(asPlayer, 'playerProgress/' + PLAYER)));
  await assertSucceeds(updateDoc(doc(asPlayer, 'playerProgress/' + PLAYER), { seenAt: 'T1' }));
  await assertFails(updateDoc(doc(asPlayer, 'playerProgress/' + PLAYER), { badges: { top10: 'T1' } }));
  await assertFails(setDoc(doc(testEnv.authenticatedContext(OUTSIDER).firestore(), 'playerProgress/' + OUTSIDER), { badges: { top10: 'T1' } }));
  await assertFails(getDoc(doc(testEnv.authenticatedContext(OUTSIDER).firestore(), 'playerProgress/' + PLAYER)));
});

test('a round draft belongs to its player alone', async () => {
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  const draft = { data: '{}', updatedAt: '2027-07-01T00:00:00Z' };
  await assertSucceeds(setDoc(doc(asPlayer, 'roundDrafts/' + PLAYER), draft));
  await assertSucceeds(getDoc(doc(asPlayer, 'roundDrafts/' + PLAYER)));
  await assertFails(setDoc(doc(asPlayer, 'roundDrafts/' + PLAYER), { ...draft, data: 'x'.repeat(10001) }));
  await assertFails(setDoc(doc(asPlayer, 'roundDrafts/' + PLAYER), { ...draft, points: 40 }));
  await assertFails(setDoc(doc(asPlayer, 'roundDrafts/' + OUTSIDER), draft));
  await assertFails(getDoc(doc(testEnv.authenticatedContext(OUTSIDER).firestore(), 'roundDrafts/' + PLAYER)));
});

test('nobody can put a location on a public record, and one can still be removed', async () => {
  const asAdmin = await seedAdmin();
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  const spot = { lat: 52.4, lng: -1.8 };
  const ref = (db) => doc(db, 'participants/' + PLAYER);
  await assertFails(updateDoc(ref(asPlayer), { currentLocation: spot }));
  await assertFails(updateDoc(ref(asAdmin), { currentLocation: spot }));
  await assertFails(updateDoc(ref(asAdmin), { location: spot }));
  await seed(async (db) => { await updateDoc(doc(db, 'participants/' + PLAYER), { currentLocation: spot }); });
  await assertSucceeds(updateDoc(ref(asAdmin), { paidRounds: 2 }));            // an old one doesn't get in the way
  await assertFails(updateDoc(ref(asAdmin), { currentLocation: { lat: 1, lng: 1 } }));
  await assertSucceeds(updateDoc(ref(asAdmin), { currentLocation: deleteField() }));
});

test('not even an admin deletes a course directly: the server checks for rounds first', async () => {
  const asAdmin = await seedAdmin();
  await seed(async (db) => { await setDoc(doc(db, 'courses/c1'), COURSE); });
  await assertFails(deleteDoc(doc(asAdmin, 'courses/c1')));
});

test('a verified player changing their handicap stays verified, but cannot accept it themselves', async () => {
  await seed(async (db) => { await setDoc(doc(db, 'users/' + PLAYER), { ...VERIFIED_PLAYER, verification: { ...VERIFIED_PLAYER.verification, handicap: 18 } }); });
  const asPlayer = testEnv.authenticatedContext(PLAYER).firestore();
  await assertSucceeds(updateDoc(doc(asPlayer, 'users/' + PLAYER), { handicap: 24 }));
  await assertFails(updateDoc(doc(asPlayer, 'users/' + PLAYER), { 'verification.handicap': 24 }));
});
