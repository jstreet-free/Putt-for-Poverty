import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNewCourse } from '../api/_lib/courses';

const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const SI = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 2, 16, 12, 4, 14, 18, 6, 10];
const BASE = { name: 'Belfry Golf Club - Brabazon', holes: 18, pars: PARS };

test('a course without postcode or tees is still accepted, as before', () => {
  assert.deepEqual(parseNewCourse(BASE), BASE);
});

test('a postcode is tidied and kept', () => {
  assert.equal(parseNewCourse({ ...BASE, postcode: ' b76  9pr ' }).postcode, 'B76 9PR');
});

test('a bad postcode is refused', () => {
  assert.throws(() => parseNewCourse({ ...BASE, postcode: 'nowhere!' }), /postcode/);
});

test('tees copied from a scorecard are kept, extra fields dropped', () => {
  const parsed = parseNewCourse({
    ...BASE,
    tees: { men: { strokeIndex: SI, slope: 128, courseRating: 70.4, sneaky: true }, other: {} },
  });
  assert.deepEqual(parsed.tees, { men: { strokeIndex: SI, slope: 128, courseRating: 70.4 } });
});

test('a tee with a broken stroke index is refused', () => {
  assert.throws(
    () => parseNewCourse({ ...BASE, tees: { women: { strokeIndex: SI.map(() => 1), slope: 128, courseRating: 70.4 } } }),
    /Stroke index/,
  );
});
