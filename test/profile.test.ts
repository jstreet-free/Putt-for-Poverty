import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  isCompleteProfile, missingProfileFields, verificationStatus,
  isValidPostcode, isValidCdhNumber, isValidHandicapIndex, normalisePostcode,
} from '../api/_lib/profile';

const COMPLETE = {
  name: 'Sam Player',
  golfClub: 'Belfry Golf Club',
  clubPostcode: 'B76 9PR',
  gender: 'male',
  handicap: 18.4,
  cdhNumber: '1012345678',
  membershipProofUrl: 'https://example.test/proof.png',
};

test('the client and server copies of the profile rules are identical', () => {
  const body = (path: string) => {
    const text = fs.readFileSync(path, 'utf8');
    return text.slice(text.indexOf('// A player\'s Complete Profile'));
  };
  assert.equal(body('src/lib/profile.ts'), body('api/_lib/profile.ts'));
});

test('a profile with every field is complete', () => {
  assert.equal(isCompleteProfile(COMPLETE), true);
  assert.deepEqual(missingProfileFields(COMPLETE), []);
});

test('an empty profile lists everything missing', () => {
  assert.deepEqual(missingProfileFields({}), [
    'Full name', 'Home club', 'Club postcode', 'Gender', 'Handicap index', 'CDH number', 'Handicap proof',
  ]);
  assert.equal(isCompleteProfile(null), false);
});

test('blank text does not count as filled in', () => {
  assert.deepEqual(missingProfileFields({ ...COMPLETE, name: '   ', golfClub: '' }), ['Full name', 'Home club']);
});

test('a handicap of 0 is a real handicap', () => {
  assert.equal(isCompleteProfile({ ...COMPLETE, handicap: 0 }), true);
});

test('handicap index follows the World Handicap System range', () => {
  assert.equal(isValidHandicapIndex(54), true);
  assert.equal(isValidHandicapIndex(-10), true);
  assert.equal(isValidHandicapIndex(54.1), false);
  assert.equal(isValidHandicapIndex(-10.1), false);
  assert.equal(isValidHandicapIndex(NaN), false);
  assert.equal(isValidHandicapIndex('18'), false);
});

test('postcodes: UK and abroad accepted, junk refused', () => {
  for (const ok of ['B76 9PR', 'sw1a 1aa', 'EC1A1BB', '75008', '10001', 'D02 X285']) {
    assert.equal(isValidPostcode(ok), true, ok);
  }
  for (const bad of ['', 'AB', 'NOPOSTCODE', 'B76 9PR!!', '12345678901', 42]) {
    assert.equal(isValidPostcode(bad), false, String(bad));
  }
});

test('postcodes are stored upper case with single spaces', () => {
  assert.equal(normalisePostcode('  b76   9pr '), 'B76 9PR');
});

test('CDH numbers: letters and digits, 5 to 20 long', () => {
  assert.equal(isValidCdhNumber('1012345678'), true);
  assert.equal(isValidCdhNumber(' 1012345678 '), true);
  assert.equal(isValidCdhNumber('1234'), false);
  assert.equal(isValidCdhNumber('1012-345678'), false);
  assert.equal(isValidCdhNumber(1012345678), false);
});

test('verification status: incomplete, then pending until an admin decides', () => {
  assert.equal(verificationStatus({ ...COMPLETE, cdhNumber: '' }), 'incomplete');
  assert.equal(verificationStatus(COMPLETE), 'pending');
  assert.equal(verificationStatus({ ...COMPLETE, verification: { status: 'pending' } }), 'pending');
  assert.equal(verificationStatus({ ...COMPLETE, verification: { status: 'verified' } }), 'verified');
  assert.equal(verificationStatus({ ...COMPLETE, verification: { status: 'rejected', reason: 'x' } }), 'rejected');
});

test('an incomplete profile is incomplete even if it was once verified', () => {
  assert.equal(verificationStatus({ ...COMPLETE, membershipProofUrl: '', verification: { status: 'verified' } }), 'incomplete');
});
