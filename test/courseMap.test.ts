import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCourses } from '../api/_lib/courseMap';
import { parsForLobby as serverParsForLobby } from '../api/_lib/courses';
import { mapCourseShape, parsForLobby } from '../src/lib/courseMath';

// Shaped like a real Overpass response to buildQuery(): the courses the point
// is inside (ids only), a "split" marker, then each course followed by the
// holes mapped within it.
const hole = (ref: string, par?: string, extra: Record<string, string> = {}, center = { lat: 56.35, lon: -2.81 }) => ({
  type: 'way', id: Math.floor(Math.random() * 1e9), center,
  tags: { golf: 'hole', ref, ...(par ? { par } : {}), ...extra },
});
const course = (id: number, name: string, center: { lat: number; lon: number }) => ({
  type: 'way', id, center, tags: { leisure: 'golf_course', name },
});

test('the course the player is inside comes first, with its par per hole', () => {
  const elements = [
    { type: 'way', id: 1 },
    { type: 'split', id: 1 },
    course(2, 'New Course', { lat: 56.354, lon: -2.817 }),
    hole('1', '4'),
    course(1, 'Old Course', { lat: 56.352, lon: -2.814 }),
    hole('1', '4'), hole('5', '5'), hole('8', '3'), hole('9', '4;5'),
  ];
  const courses = parseCourses(elements, 56.3433, -2.8030);
  assert.equal(courses[0].name, 'Old Course');
  assert.equal(courses[0].inside, true);
  assert.equal(courses[0].id, 'osm-way-1');
  assert.deepEqual(courses[0].holePars, { 1: 4, 5: 5, 8: 3, 9: 4 }); // "4;5" -> first tee's par
  assert.equal(courses[1].inside, false);
});

test('one area with several named courses becomes one choice per course', () => {
  const elements = [
    { type: 'split', id: 1 },
    course(7, 'The Belfry', { lat: 52.562, lon: -1.735 }),
    hole('1', '4', { 'golf:course:name': 'Brabazon' }),
    hole('1', '5', { 'golf:course:name': 'Derby' }),
    hole('2', undefined, { 'golf:course:name': 'PGA National' }),
    hole('7', '3'), // unlabelled stray: too few to be a course of its own
  ];
  const names = parseCourses(elements, 52.56, -1.73).map((c) => c.name).sort();
  assert.deepEqual(names, ['The Belfry — Brabazon', 'The Belfry — Derby', 'The Belfry — PGA National']);
});

test('when two holes claim one number, the one nearer the course wins', () => {
  const centre = { lat: 56.35, lon: -2.81 };
  const elements = [
    { type: 'split', id: 1 },
    course(3, 'Links', centre),
    hole('3', '5', {}, { lat: 56.36, lon: -2.83 }), // neighbour's hole crossing the boundary
    hole('3', '3', {}, { lat: 56.3501, lon: -2.8101 }),
  ];
  assert.deepEqual(parseCourses(elements, 56.35, -2.81)[0].holePars, { 3: 3 });
});

test('a map course numbered 1-9 is a 9-hole course, even with a stray back-nine hole', () => {
  const shape = mapCourseShape({ 1: 4, 2: 3, 3: 5, 4: 4, 5: 4, 6: 3, 7: 4, 8: 5, 9: 4, 12: 3 });
  assert.equal(shape.holes, 9);
  assert.equal(shape.known, 9);
  assert.deepEqual(shape.pars, [4, 3, 5, 4, 4, 3, 4, 5, 4]);
});

test('a partly mapped 18-hole course says which holes are missing', () => {
  const shape = mapCourseShape({ 1: 4, 2: 5, 10: 4, 18: 5 });
  assert.equal(shape.holes, 18);
  assert.equal(shape.known, 4);
  assert.equal(shape.pars[2], null);
  assert.equal(shape.pars[17], 5);
});

test("a course's par for a lobby: 9 played twice for 18, front nine of 18 for 9", () => {
  const nine = { holes: 9 as const, pars: [4, 4, 3, 5, 4, 4, 3, 5, 4] };
  const eighteen = { holes: 18 as const, pars: [...nine.pars, 5, 4, 4, 3, 4, 4, 5, 3, 4] };
  assert.deepEqual(parsForLobby(nine, 18), [...nine.pars, ...nine.pars]);
  assert.deepEqual(parsForLobby(eighteen, 9), nine.pars);
  assert.deepEqual(parsForLobby(eighteen, 18), eighteen.pars);
  // The server's copy must agree, or the live leaderboard and final result differ.
  for (const [c, h] of [[nine, 9], [nine, 18], [eighteen, 9], [eighteen, 18]] as const) {
    assert.deepEqual(serverParsForLobby(c, h), parsForLobby(c, h));
  }
});

test('nine holes played twice, written "5/14", give a par and stroke index to both', () => {
  const elements = [
    { type: 'split', id: 1 },
    course(4, 'Nine', { lat: 56.35, lon: -2.81 }),
    hole('5/14', '3', { handicap: '10 / 3' }),
    hole('2;11', '4', { handicap: '7' }), // one index for two holes: can't tell whose
  ];
  const [nine] = parseCourses(elements, 56.35, -2.81);
  assert.deepEqual(nine.holePars, { 5: 3, 14: 3, 2: 4, 11: 4 });
  assert.deepEqual(nine.menSi, { 5: 10, 14: 3 });
});

test("men's and women's stroke indexes are read apart", () => {
  const elements = [
    { type: 'split', id: 1 },
    course(5, 'Both', { lat: 56.35, lon: -2.81 }),
    hole('1', '4', { 'handicap:men': '7', 'handicap:women': '3' }),
    hole('2', '4', { handicap: '11' }),
  ];
  const [both] = parseCourses(elements, 56.35, -2.81);
  assert.deepEqual(both.menSi, { 1: 7, 2: 11 });
  assert.deepEqual(both.womenSi, { 1: 3 });
});

test('two unlabelled courses in one area: holes they disagree on are left out', () => {
  const far = { lat: 56.36, lon: -2.83 };
  const elements = [
    { type: 'split', id: 1 },
    course(6, 'Two Courses', { lat: 56.35, lon: -2.81 }),
    hole('1', '4'), hole('2', '3'), hole('3', '5'),
    hole('1', '4', {}, far), hole('2', '5', {}, far), hole('3', '4', {}, far),
  ];
  assert.deepEqual(parseCourses(elements, 56.35, -2.81)[0].holePars, { 1: 4 });
});

test('a course name typed in two ways is still one course', () => {
  const elements = [
    { type: 'split', id: 1 },
    course(8, 'Resort', { lat: 50.9, lon: 0.1 }),
    hole('1', '4', { 'golf:course:name': 'East' }), hole('2', '5', { 'golf:course:name': 'east' }),
    hole('1', '3', { 'golf:course:name': 'West' }),
  ];
  const courses = parseCourses(elements, 50.9, 0.1);
  assert.deepEqual(courses.map((c) => c.id).sort(), ['osm-way-8-east', 'osm-way-8-west']);
  assert.deepEqual(courses.find((c) => c.id === 'osm-way-8-east')!.holePars, { 1: 4, 2: 5 });
});
