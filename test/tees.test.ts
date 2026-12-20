import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { eventReadiness, teeForGender, teePars, validateStrokeIndex, validateTee } from '../api/_lib/tees';

const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5]; // par 72
const SI = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 2, 16, 12, 4, 14, 18, 6, 10];
const MEN = { strokeIndex: SI, slope: 128, courseRating: 70.4 };
const WOMEN = { pars: PARS.map((p, i) => (i === 0 ? 5 : p)), strokeIndex: SI, slope: 131, courseRating: 74.1 };
const READY = { holes: 18, pars: PARS, checked: true, tees: { men: MEN, women: WOMEN } };

test('the client and server copies of the tee rules are identical', () => {
  const body = (path: string) => {
    const text = fs.readFileSync(path, 'utf8');
    return text.slice(text.indexOf('// A Course\'s Tees'));
  };
  assert.equal(body('src/lib/tees.ts'), body('api/_lib/tees.ts'));
});

test('a checked 18-hole course with both tees is ready', () => {
  assert.deepEqual(eventReadiness(READY), { ready: true, missing: [] });
});

test('readiness lists everything still to do', () => {
  assert.deepEqual(eventReadiness({ holes: 9, pars: PARS.slice(0, 9), checked: false }).missing, [
    '18 holes', 'an admin check of the pars', "men's yellow tees", "women's red tees",
  ]);
});

test('a course missing only the women\'s tee is not ready', () => {
  const r = eventReadiness({ ...READY, tees: { men: MEN } });
  assert.equal(r.ready, false);
  assert.deepEqual(r.missing, ["women's red tees"]);
});

test('stroke index must use 1-18 once each', () => {
  assert.equal(validateStrokeIndex(SI, 18), null);
  const repeated = [...SI];
  repeated[0] = 1; // 1 twice, 7 missing
  assert.match(validateStrokeIndex(repeated, 18)!, /missing 7/);
  assert.match(validateStrokeIndex(SI.slice(0, 17), 18)!, /each of the 18 holes/);
  assert.match(validateStrokeIndex([...SI.slice(0, 17), 19], 18)!, /from 1 to 18/);
  assert.match(validateStrokeIndex([...SI.slice(0, 17), 1.5], 18)!, /whole number/);
});

test('slope must be a whole number from 55 to 155', () => {
  assert.equal(validateTee({ ...MEN, slope: 55 }, READY), null);
  assert.equal(validateTee({ ...MEN, slope: 155 }, READY), null);
  assert.match(validateTee({ ...MEN, slope: 54 }, READY)!, /Slope/);
  assert.match(validateTee({ ...MEN, slope: 156 }, READY)!, /Slope/);
  assert.match(validateTee({ ...MEN, slope: 128.5 }, READY)!, /Slope/);
});

test('course rating has at most one decimal and sits near par', () => {
  assert.match(validateTee({ ...MEN, courseRating: 70.45 }, READY)!, /one decimal/);
  assert.match(validateTee({ ...MEN, courseRating: 50 }, READY)!, /too far from par 72/);
  assert.equal(validateTee({ ...MEN, courseRating: 87 }, READY), null);
  for (const r of [69.3, 71.1, 72.7, 64.9]) assert.equal(validateTee({ ...MEN, courseRating: r }, READY), null, String(r));
});

test('a tee\'s own pars are checked, and its rating is judged against them', () => {
  assert.match(validateTee({ ...WOMEN, pars: PARS.slice(0, 17) }, READY)!, /each of the 18 holes/);
  assert.match(validateTee({ ...WOMEN, pars: PARS.map(() => 7) }, READY)!, /from 2 to 6/);
  // Women's pars total 73 here, and 88.5 is 15.5 above it: too far.
  assert.match(validateTee({ ...WOMEN, courseRating: 88.5 }, READY)!, /par 73/);
});

test('a tee without its own pars plays to the course pars', () => {
  assert.deepEqual(teePars(READY, 'men'), PARS);
  assert.equal(teePars(READY, 'women')[0], 5);
});

test('gender picks the tee', () => {
  assert.equal(teeForGender('male'), 'men');
  assert.equal(teeForGender('female'), 'women');
  assert.equal(teeForGender(undefined), null);
});
