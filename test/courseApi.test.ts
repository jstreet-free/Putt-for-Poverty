import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ApiCourse, ApiTee, callApi, courseOptions, labelOf, matchClub, mergeScorecard, parseClubCourses, parseClubs, parseCourse, readLimits, readScorecard,
} from '../api/_lib/courseApi';
import { distinctive, sameName } from '../api/_lib/courseNames';
import { courseDirectory } from '../api/_lib/courseDirectory';

// What the API really answered for Edgbaston in December 2026, cut down.
const REAL = JSON.parse(fs.readFileSync(new URL('./fixtures/edgbaston-api.json', import.meta.url), 'utf8'));
const EDGBASTON = courseDirectory().get('osm-way-145105525')!;

const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const SI = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 2, 16, 12, 4, 14, 18, 6, 10];
const tee = (over: Partial<ApiTee> = {}, pars: (number | null)[] = PARS, si: (number | null)[] = SI): ApiTee => ({
  name: 'Yellow', colour: 'Yellow', gender: 'Male', slope: 128, rating: 70.4, holes: pars.map((par, i) => ({ n: i + 1, par, si: si[i] })), ...over,
});
const red = (over: Partial<ApiTee> = {}, pars?: number[]) => tee({ name: 'Red', colour: 'red', gender: 'Female', slope: 125, rating: 72.1, ...over }, pars);
const course = (...tees: ApiTee[]): ApiCourse => ({ id: 'c1', name: 'Test', holes: 18, tees });
const MEN = { strokeIndex: SI, slope: 128, courseRating: 70.4 };
const WOMEN = { strokeIndex: SI, slope: 125, courseRating: 72.1 };

test('the two copies of courseNames.ts match', () => {
  const body = (p: string) => fs.readFileSync(p, 'utf8').split('\n').slice(1).join('\n');
  assert.equal(body('api/_lib/courseNames.ts'), body('src/lib/courseNames.ts'));
});

test('names compare by the words that tell courses apart', () => {
  assert.ok(sameName('The Abbey Hotel', 'Abbey Hotel Golf, Health Club And Spa'));
  assert.ok(sameName('Handsworth Golf Club', 'Handsworth Golf Club ( 1007587)'));
  assert.ok(!sameName('Harborne Golf Club', 'Harborne Church Farm Golf Club'));
  assert.ok(!sameName('Golf Club', 'The Golf Course')); // nothing to go on
  assert.deepEqual(distinctive('Bude & North Cornwall Golf Club'), ['bude', 'cornwall', 'north']);
});

test('the real answer: club matched, one course out of two listings, yellow only', () => {
  const club = matchClub(EDGBASTON, parseClubs(REAL.nearby))!;
  assert.equal(club.name, 'Edgbaston Golf Club');
  const { several, options } = courseOptions(parseClubCourses({ club: REAL.club }), club.name, EDGBASTON.name);
  assert.deepEqual([several, options.length], [false, 1]);
  const { sure, prefill } = readScorecard(parseCourse(REAL.course)!);
  assert.deepEqual(sure!.pars, [4, 4, 3, 4, 3, 4, 3, 4, 4, 4, 4, 4, 4, 3, 4, 4, 5, 4]);
  assert.deepEqual([sure!.tees.men!.slope, sure!.tees.men!.courseRating, sure!.tees.men!.pars], [123, 69.3, undefined]);
  assert.equal(sure!.tees.women, undefined);     // three red Tees, none marked as women's
  assert.equal(prefill.tees!.women, undefined);  // and two that could be: too unclear even to suggest
});

test('an unclear club match is no match', () => {
  const at = { name: 'Moseley Golf Course', lat: 52.43, lng: -1.88 };
  const club = (id: string, name: string, lat = 52.43) => ({ id, name, lat, lng: -1.88 });
  assert.equal(matchClub(at, [club('a', 'Moseley Golf Club'), club('b', 'Olton Golf Club')])?.id, 'a');
  assert.equal(matchClub(at, [club('a', 'Moseley Golf Club'), club('b', 'Moseley GC')]), null); // two
  assert.equal(matchClub(at, [club('a', 'Moseley Golf Club', 52.46)]), null);                   // 3 km away
  assert.equal(matchClub(at, [club('b', 'Moseley Park Golf Club')]), null);                     // another name
  assert.equal(matchClub(at, []), null);
});

test("women's Tee: red and marked as women's; its pars kept only when different", () => {
  assert.deepEqual(readScorecard(course(tee(), red())).sure, { pars: PARS, tees: { men: MEN, women: WOMEN } });
  const longer = PARS.map((p, i) => (i === 0 ? 5 : p));
  assert.deepEqual(readScorecard(course(tee(), red({}, longer))).sure!.tees.women, { pars: longer, ...WOMEN });
  assert.ok(readScorecard(course(tee(), red({ gender: '', name: 'Ladies Red' }))).sure!.tees.women);
});

test("a red Tee with no gender only fills in a form; a men's red one is never the women's", () => {
  const none = readScorecard(course(tee(), red({ gender: '' })));
  assert.deepEqual([none.sure!.tees.women, none.prefill.tees!.women], [undefined, WOMEN]);
  const mens = readScorecard(course(tee(), red({ gender: 'Male' })));
  assert.deepEqual([mens.sure!.tees.women, mens.prefill.tees!.women], [undefined, undefined]);
});

test('no other Tee stands in for yellow', () => {
  for (const t of [tee({ name: 'Winter Yellow' }), tee({ name: 'White', colour: 'White' }), tee({ name: 'Yellow', colour: 'White' }), tee({ gender: 'Female' })]) {
    assert.deepEqual(readScorecard(course(t)), { sure: null, prefill: {} });
  }
  assert.equal(readScorecard(course(tee({ gender: '' }))).sure, null);           // no gender: only a suggestion
  assert.deepEqual(readScorecard(course(tee({ gender: '' }))).prefill.pars, PARS);
  assert.equal(readScorecard(course(tee(), tee({ slope: 131 }))).sure, null);    // two different yellows
  assert.ok(readScorecard(course(tee(), tee())).sure);                           // the same one twice
});

test('null or impossible data is refused', () => {
  const bad = [
    tee({ slope: null }), tee({ rating: null }), tee({ rating: 12 }), tee({ slope: 300 }), tee({ holes: [] }),
    tee({}, [null, ...PARS.slice(1)]), tee({}, [1, ...PARS.slice(1)]), tee({}, PARS, [null, ...SI.slice(1)]), tee({}, PARS, [1, ...SI.slice(1)]),
    tee({ holes: tee().holes.slice(0, 9) }),
  ];
  for (const t of bad) assert.equal(readScorecard(course(t)).sure, null);
  assert.equal(readScorecard({ ...course(tee()), holes: 9 }).sure, null);
  assert.deepEqual(parseClubs({ clubs: [null, { id: 'x' }, { id: 'y', name: 'Y', latitude: null, longitude: 1 }] }), []);
  assert.deepEqual([parseClubs(null), parseClubCourses(null), parseCourse(null)], [[], [], null]);
});

test('a club with several courses offers a choice; a course listed twice is not two', () => {
  const c = (id: string, name: string, ...tees: ApiTee[]): ApiCourse => ({ id, name, holes: 18, tees });
  const two = courseOptions([c('a', 'The Belfry Brabazon', tee()), c('b', 'PGA National', tee()), { ...c('n', 'Short'), holes: 9 }], 'The Belfry', 'The Belfry');
  assert.deepEqual([two.several, two.options.map((o) => o.label)], [true, ['brabazon', 'pga national']]);
  const twice = courseOptions([c('a', 'Olton Golf Club', tee()), c('b', 'Olton', tee())], 'Olton Golf Club', 'Olton Golf Course');
  assert.deepEqual([twice.several, twice.options.map((o) => o.apiIds)], [false, [['a', 'b']]]);
  // Its listings count only where they agree.
  const read = (...tees: ApiTee[]) => readScorecard(...tees.map((t, i) => c(String(i), 'Olton', t)));
  assert.deepEqual(read(tee(), tee()).sure, readScorecard(c('a', 'Olton', tee())).sure);
  assert.ok(read(tee(), tee()).sure);
  assert.equal(read(tee(), tee({ slope: 99 })).sure, null);
  assert.deepEqual(read(tee(), tee({}, PARS.map((p, i) => (i === 2 ? 4 : p)))), { sure: null, prefill: {} });
  assert.equal(labelOf('Edgbaston', 'Edgbaston Golf Club'), '');
});

test('checked pars and Tees are never overwritten', () => {
  const api = { pars: PARS, tees: { men: { ...MEN, slope: 131 }, women: WOMEN } };
  const listed = { holes: 18, pars: PARS, checked: true, tees: { men: MEN } };
  assert.deepEqual(mergeScorecard(listed, api), { tees: { men: MEN, women: WOMEN } }); // only the missing one
  assert.equal(mergeScorecard({ ...listed, tees: { men: MEN, women: WOMEN } }, api), null);
  const other = PARS.map((p, i) => (i === 2 ? 4 : p));
  assert.equal(mergeScorecard({ ...listed, pars: other }, api), null);
  assert.equal(mergeScorecard({ ...listed, holes: 9 }, api), null);
});

test('an Unchecked Course is checked only when the API agrees with all of it', () => {
  const api = { pars: PARS, tees: { men: MEN } };
  assert.deepEqual(mergeScorecard({ holes: 18, pars: PARS, checked: false }, api), { checked: true, tees: { men: MEN } });
  assert.deepEqual(mergeScorecard({ holes: 18, pars: PARS.map(() => 4), checked: false }, api), { apiVersion: api });
  assert.deepEqual(mergeScorecard({ holes: 18, pars: PARS, checked: false, tees: { men: { ...MEN, slope: 155 } } }, api), { apiVersion: api });
  assert.deepEqual(mergeScorecard({ holes: 18, pars: PARS, checked: false, tees: { women: WOMEN } }, api), { apiVersion: api }); // nobody vouches for red
});

test("the API's own count of what's left is read from its headers", () => {
  const headers = new Headers({ 'x-ratelimit-requests-limit': '200', 'x-ratelimit-requests-remaining': '197', 'x-ratelimit-requests-reset': '100' });
  assert.deepEqual(readLimits(headers, 5000), { limit: 200, remaining: 197, resetAt: 105_000 });
  assert.equal(readLimits(new Headers(), 0), null);
});

test('too many this minute, none left this month, and down are told apart', async () => {
  const answer = (status: number, body: string, headers: Record<string, string> = {}) => callApi('/x', 'key', 0, async () => new Response(body, { status, headers }));
  assert.equal((await answer(429, '{"message":"Too many requests"}')).kind, 'minute');
  assert.equal((await answer(429, '{"message":"You have exceeded the MONTHLY quota"}')).kind, 'month');
  assert.equal((await answer(429, '', { 'x-ratelimit-requests-limit': '200', 'x-ratelimit-requests-remaining': '0', 'x-ratelimit-requests-reset': '9' })).kind, 'month');
  assert.equal((await answer(404, '')).kind, 'missing');
  assert.equal((await answer(500, '')).kind, 'down');
  assert.equal((await answer(200, '<html>')).kind, 'down');
  assert.equal((await callApi('/x', 'key', 0, async () => { throw new Error('offline'); })).kind, 'down');
});

test('the directory is read from disk, with its several-course clubs marked', () => {
  assert.ok(courseDirectory().size > 2500);
  assert.equal(EDGBASTON.name, 'Edgbaston Golf Course');
  assert.ok([...courseDirectory().values()].some((e) => e.several));
});
