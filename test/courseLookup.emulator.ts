// The course lookup and import against the Firestore emulator, with a fake
// course API. Never makes a real request or runs against a real database.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error('Refusing to run: FIRESTORE_EMULATOR_HOST is not set (this test writes to Firestore).');
}
delete process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
process.env.RAPIDAPI_KEY = 'fake-key-for-tests';
globalThis.fetch = (async () => { throw new Error('A real request was attempted.'); }) as typeof fetch;

const { db } = await import('../api/_lib/firebaseAdmin');
const { LOOKUPS_PER_DAY, importCourses, lookupCourse } = await import('../api/_lib/courseLookup');
const { courseDirectory } = await import('../api/_lib/courseDirectory');
const { default: handler, lookup } = await import('../api/courses');

const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const SI = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 2, 16, 12, 4, 14, 18, 6, 10];
const MOSELEY = 'osm-way-23785312', OLTON = 'osm-way-24822555';
const MEN = { strokeIndex: SI, slope: 128, courseRating: 70.4 };
const holes = PARS.map((par, i) => ({ hole_number: i + 1, par, stroke_index: SI[i] }));
const yellow = { name: 'Yellow', colour: 'Yellow', gender: 'Male', slope_rating: 128, course_rating: 70.4, holes };
const red = { name: 'Red', colour: 'Red', gender: 'Female', slope_rating: 125, course_rating: 72.1, holes };

// One club for each directory course asked about, with `courses` at each.
function fakeApi(over: { courses?: any[]; status?: number; body?: string; headers?: Record<string, string>; clubs?: any[] } = {}) {
  const courses = over.courses ?? [{ id: 'main', name: 'Main', holes: 18, tee_sets: [yellow, red] }];
  const calls: string[] = [];
  const fetcher = (async (url: any) => {
    const u = new URL(String(url));
    calls.push(u.pathname);
    if (over.status) return new Response(over.body ?? '', { status: over.status, headers: over.headers });
    await new Promise((r) => setTimeout(r, 30));
    const all = [...courseDirectory().values()].filter((e) => !e.short);
    let json: any;
    if (u.pathname === '/clubs/nearby') {
      const wide = Number(u.searchParams.get('radius_miles')) > 3;
      const near = all.filter((e) => (wide ? [MOSELEY, OLTON].includes(e.id) : String(e.lat) === u.searchParams.get('lat')));
      json = { clubs: over.clubs ?? near.map((e) => ({ id: e.id, name: e.name, latitude: e.lat, longitude: e.lng, postcode: null })) };
    } else if (u.pathname.startsWith('/clubs/')) {
      const e = courseDirectory().get(u.pathname.split('/')[2]);
      json = { name: e?.name, courses: courses.map((c) => ({ ...c, name: c.name === 'Main' ? e?.name : c.name, id: `${c.id}~${e?.id}`, tee_sets: c.tee_sets.map(({ holes: _h, ...t }: any) => t) })) };
    } else {
      json = courses.find((c) => c.id === decodeURIComponent(u.pathname.split('/')[2]).split('~')[0]);
    }
    return new Response(JSON.stringify(json), { headers: over.headers });
  }) as typeof fetch;
  return { fetch: fetcher, calls };
}
const get = async (path: string) => (await db.doc(path).get()).data();

beforeEach(async () => {
  for (const c of await db.listCollections()) {
    const snap = await c.get();
    await Promise.all(snap.docs.map((d) => d.ref.delete()));
  }
});

test('a new course is looked up, saved and ready; the next player makes no request', async () => {
  const api = fakeApi();
  assert.deepEqual(await lookupCourse('ann', { courseId: MOSELEY }, api), { status: 'found', id: MOSELEY });
  const saved = (await get(`courses/${MOSELEY}`))!;
  assert.deepEqual([saved.name, saved.source, saved.checked, saved.checkedBy], ['Moseley Golf Course', 'api', true, 'api']);
  assert.deepEqual(saved.tees.men, MEN);
  assert.equal(api.calls.length, 3);
  assert.deepEqual(await lookupCourse('bob', { courseId: MOSELEY, tee: 'women' }, api), { status: 'found', id: MOSELEY });
  assert.equal(api.calls.length, 3);
  assert.equal((await get('courseApi/usage'))!.used, 3);
});

test('two lookups at once make one set of requests', async () => {
  const api = fakeApi();
  const both = await Promise.all([lookupCourse('ann', { courseId: MOSELEY }, api), lookupCourse('bob', { courseId: MOSELEY }, api)]);
  // The second is told to wait, or finds the first one's answer already saved.
  assert.ok(both.some((r) => r.status === 'found') && both.every((r) => ['found', 'wait'].includes(r.status)));
  assert.equal(api.calls.length, 3);
  assert.equal((await lookupCourse('bob', { courseId: MOSELEY }, api)).status, 'found');
  assert.equal(api.calls.length, 3);
});

test('not found is remembered', async () => {
  const api = fakeApi({ clubs: [] });
  for (let i = 0; i < 2; i++) assert.deepEqual(await lookupCourse('ann', { courseId: MOSELEY }, api), { status: 'form', reason: 'not-found' });
  assert.equal(api.calls.length, 1);
  assert.equal(await get(`courses/${MOSELEY}`), undefined);
});

test('no yellow Tee: no third request, nothing saved', async () => {
  const api = fakeApi({ courses: [{ id: 'main', name: 'Main', holes: 18, tee_sets: [{ ...yellow, name: 'Winter Yellow' }] }] });
  assert.equal((await lookupCourse('ann', { courseId: MOSELEY }, api)).status, 'form');
  assert.equal(api.calls.length, 2);
  assert.equal(await get(`courses/${MOSELEY}`), undefined);
});

test('a course the API lists twice is saved only if both listings agree', async () => {
  const listed = (second: any) => fakeApi({ courses: [{ id: 'a', name: 'Moseley Golf Club', holes: 18, tee_sets: [yellow, red] }, { id: 'b', name: 'Moseley', holes: 18, tee_sets: [second] }] });
  const differs = listed({ ...yellow, slope_rating: 99 });
  assert.equal((await lookupCourse('ann', { courseId: MOSELEY }, differs)).status, 'form');
  assert.equal(await get(`courses/${MOSELEY}`), undefined);
  await Promise.all([db.doc(`courseApi/lookup-${MOSELEY}`).delete(), db.doc('courseApi/usage').delete()]); // a new minute
  const agrees = listed(yellow);
  assert.deepEqual(await lookupCourse('ann', { courseId: MOSELEY }, agrees), { status: 'found', id: MOSELEY });
  assert.deepEqual((await get(`courses/${MOSELEY}`))!.tees.men, MEN);
  assert.equal(agrees.calls.length, 4);
});

test("a yellow Tee that isn't marked as the men's fills in the form instead", async () => {
  const api = fakeApi({ courses: [{ id: 'main', name: 'Main', holes: 18, tee_sets: [{ ...yellow, gender: null }] }] });
  const r: any = await lookupCourse('ann', { courseId: MOSELEY }, api);
  assert.deepEqual([r.status, r.prefill.pars], ['form', PARS]);
  assert.equal(await get(`courses/${MOSELEY}`), undefined);
});

test('a club with several courses: the player chooses, and each has its own id and name', async () => {
  const api = fakeApi({ courses: [{ id: 'w', name: 'West Course', holes: 18, tee_sets: [yellow] }, { id: 'e', name: 'East Course', holes: 18, tee_sets: [yellow] }] });
  const r = await lookupCourse('ann', { courseId: MOSELEY }, api);
  assert.deepEqual(r, { status: 'choose', courses: [{ id: `${MOSELEY}-west`, name: 'West Course' }, { id: `${MOSELEY}-east`, name: 'East Course' }] });
  assert.deepEqual(await lookupCourse('ann', { courseId: MOSELEY, choice: `${MOSELEY}-east` }, api), { status: 'found', id: `${MOSELEY}-east` });
  assert.equal((await get(`courses/${MOSELEY}-east`))!.name, 'Moseley Golf Course — East Course');
  assert.equal(await get(`courses/${MOSELEY}`), undefined);
  assert.equal((await lookupCourse('ann', { courseId: MOSELEY, choice: 'made-up' }, api)).status, 'form');
  assert.equal(api.calls.length, 3); // the choice used the club already saved
});

test('checked pars and Tees stay as an admin left them', async () => {
  const mine = { ...MEN, slope: 111 };
  const point = courseDirectory().get(MOSELEY)!;
  const base = { name: 'Moseley', holes: 18, checked: true, checkedBy: 'admin', lat: point.lat, lng: point.lng, source: 'typed' };
  await db.doc(`courses/${MOSELEY}`).set({ ...base, pars: PARS, tees: { men: mine } });
  assert.equal((await lookupCourse('eve', { courseId: MOSELEY, tee: 'women' }, fakeApi())).status, 'found');
  const after = (await get(`courses/${MOSELEY}`))!;
  assert.deepEqual([after.tees.men, after.tees.women.slope, after.checkedBy], [mine, 125, 'admin']);

  const pars = PARS.map(() => 4);
  await db.doc(`courses/${MOSELEY}`).set({ ...base, pars });
  assert.equal((await lookupCourse('eve', { courseId: MOSELEY, tee: 'women' }, fakeApi())).status, 'form');
  assert.deepEqual([(await get(`courses/${MOSELEY}`))!.pars, (await get(`courses/${MOSELEY}`))!.tees], [pars, undefined]);
});

test('an Unchecked Course that disagrees keeps both versions for an admin', async () => {
  const point = courseDirectory().get(MOSELEY)!;
  const typed = { name: 'Moseley Golf Course', holes: 18, checked: false, lat: point.lat, lng: point.lng, source: 'typed' };
  await db.doc('courses/typed1').set({ ...typed, pars: PARS.map(() => 5) });
  // The same course under a typed id: no second copy is made.
  assert.deepEqual(await lookupCourse('ann', { courseId: MOSELEY }, fakeApi()), { status: 'found', id: 'typed1' });
  const after = (await get('courses/typed1'))!;
  assert.deepEqual([after.checked, after.pars[0], after.apiVersion.pars], [false, 5, PARS]);
  assert.equal(await get(`courses/${MOSELEY}`), undefined);
});

test('the per-minute limit says wait, and carrying on repeats nothing', async () => {
  const api = fakeApi();
  let now = 1_800_000_000_000;
  const deps = { ...api, now: () => now };
  await db.doc('courseApi/usage').set({ used: 4, remaining: 100, limit: 200, month: '2027-01', recent: [1, 2, 3, 4].map((n) => now - n * 1000).reverse() });
  const r: any = await lookupCourse('ann', { courseId: MOSELEY }, deps);
  assert.equal(r.status, 'wait');
  assert.ok(r.seconds > 0 && r.seconds <= 60);
  assert.equal(api.calls.length, 1);
  now += 61_000;
  assert.equal((await lookupCourse('ann', { courseId: MOSELEY }, deps)).status, 'found');
  assert.equal(api.calls.length, 3);
});

test('the monthly limit stops requests until it resets', async () => {
  let now = 1_800_000_000_000;
  await db.doc('courseApi/usage').set({ used: 200, remaining: 0, limit: 200, resetAt: now + 5000, recent: [] });
  const api = fakeApi();
  const deps = { ...api, now: () => now };
  assert.deepEqual(await lookupCourse('ann', { courseId: MOSELEY }, deps), { status: 'form', reason: 'limit' });
  assert.equal(api.calls.length, 0);
  now += 60_000;
  assert.equal((await lookupCourse('ann', { courseId: MOSELEY }, deps)).status, 'found');

  const refused = fakeApi({ status: 429, body: 'You have exceeded the MONTHLY quota' });
  assert.deepEqual(await lookupCourse('ann', { courseId: OLTON }, { ...refused, now: () => now + 120_000 }), { status: 'form', reason: 'limit' });
  assert.equal((await get('courseApi/usage'))!.remaining, 0);
});

test('the API being down, or no key, opens the form and is not remembered as not found', async () => {
  assert.deepEqual(await lookupCourse('ann', { courseId: MOSELEY }, fakeApi({ status: 503 })), { status: 'form', reason: 'down' });
  const key = process.env.RAPIDAPI_KEY;
  delete process.env.RAPIDAPI_KEY;
  assert.deepEqual(await lookupCourse('ann', { courseId: MOSELEY }, fakeApi()), { status: 'form', reason: 'down' });
  process.env.RAPIDAPI_KEY = key;
  assert.equal((await lookupCourse('ann', { courseId: MOSELEY }, fakeApi())).status, 'found');
});

test('a player can start only so many new lookups a day; admins are not limited', async () => {
  const ids = [...courseDirectory().values()].filter((e) => !e.short && !e.several).slice(0, LOOKUPS_PER_DAY + 1).map((e) => e.id);
  let now = Date.UTC(2027, 0, 10, 1);
  const none = fakeApi({ clubs: [] });
  for (const [i, id] of ids.entries()) {
    now += 61_000;
    const r: any = await lookupCourse('ann', { courseId: id }, { ...none, now: () => now });
    assert.equal(r.reason, i < LOOKUPS_PER_DAY ? 'not-found' : 'limit');
  }
  assert.equal(none.calls.length, LOOKUPS_PER_DAY);
  assert.equal((await lookupCourse(null, { courseId: ids.at(-1) }, { ...none, now: () => now }) as any).reason, 'not-found');
  assert.equal((await lookupCourse('ann', { courseId: MOSELEY }, { ...none, now: () => now + 86_400_000 }) as any).reason, 'not-found');
});

test('a made-up course id is refused, and so is anyone not signed in', async () => {
  const api = fakeApi();
  await assert.rejects(lookupCourse('ann', { courseId: 'osm-way-1' }, api), /not in the Course Directory/);
  await assert.rejects(lookupCourse('ann', { courseId: '../users/ann' }, api), /courseId is required/);
  await assert.rejects(lookupCourse('ann', { courseId: MOSELEY, tee: 'blue' }, api), /tee must be/);
  assert.equal(api.calls.length, 0);
  let status = 0;
  const res: any = { status: (s: number) => { status = s; return res; }, json: () => res };
  await handler({ method: 'POST', headers: {}, body: { action: 'lookup', courseId: MOSELEY } }, res);
  assert.equal(status, 401);
});

test('only registered players and admins can look up', async () => {
  const api = fakeApi();
  const caller = (uid: string) => ({ uid, email: null, emailVerified: false });
  await assert.rejects(lookup(caller('nobody'), { courseId: MOSELEY }, api), /Only registered players/);
  assert.equal(api.calls.length, 0);
  await db.doc('participants/ann').set({ name: 'Ann' });
  await db.doc('users/boss').set({ role: 'admin' });
  assert.equal((await lookup(caller('ann'), { courseId: MOSELEY }, api)).status, 'found');
  assert.equal((await lookup(caller('boss'), { courseId: OLTON }, { ...api, now: () => Date.now() + 61_000 })).status, 'found');
  assert.equal(await get('courseApi/player-boss'), undefined);
});

const AREA = { near: { lat: 52.4862, lng: -1.8904 }, radiusMiles: 15, maxRequests: 70 };

test("the import's dry run asks and writes nothing", async () => {
  const api = fakeApi();
  const r = await importCourses(AREA, false, api);
  assert.ok(r.planned.length > 40 && r.planned.every((c) => !c.short));
  assert.equal(r.mostRequests, 70);
  assert.deepEqual([api.calls.length, (await db.listCollections()).length], [0, 0]);
});

test('the import respects --max-requests, waits for the minute, and carries on without repeating', async () => {
  const api = fakeApi();
  let now = 1_800_000_000_000, slept = 0;
  const deps = { ...api, now: () => now, sleep: async (ms: number) => { slept += ms; now += ms; } };
  const first = await importCourses({ ...AREA, maxRequests: 4 }, true, deps);
  assert.deepEqual([first.requests, api.calls.length, first.saved, first.stopped], [4, 4, ['Moseley Golf Course'], 'Reached --max-requests 4.']);
  const second = await importCourses({ ...AREA, maxRequests: 70 }, true, deps);
  assert.deepEqual([second.requests, second.saved, second.stopped], [1, ['Olton Golf Course'], null]);
  assert.equal(api.calls.length, 5);
  assert.equal(new Set(api.calls).size, 5);
  const third = await importCourses({ ...AREA, maxRequests: 1000 }, true, { ...deps });
  assert.deepEqual([third.requests, third.saved.length], [0, 0]);

  // Many in one minute: it sleeps, and still counts only what it sent.
  await Promise.all((await db.collection('courseApi').get()).docs.map((d) => d.ref.delete()));
  await Promise.all((await db.collection('courses').get()).docs.map((d) => d.ref.delete()));
  now += 120_000;
  await db.doc('courseApi/usage').set({ used: 0, remaining: 200, limit: 200, month: new Date(now).toISOString().slice(0, 7), recent: [now, now, now] });
  const again = fakeApi();
  const r = await importCourses(AREA, true, { ...deps, fetch: again.fetch });
  assert.deepEqual([r.requests, again.calls.length, r.saved.length], [5, 5, 2]);
  assert.ok(slept >= 59_000);
});
