import { DocumentReference } from 'firebase-admin/firestore';
import { db } from './admin.js';
import { refreshBoards } from './boardStore.js';
import {
  ApiClub, ApiCourse, Option, PER_MINUTE, PER_MONTH, Prefill, Scorecard, callApi, courseOptions, labelOf, matchClub,
  mergeScorecard, metresBetween, parseClubCourses, parseClubs, parseCourse, readScorecard, slug,
} from './courseApi.js';
import { DirectoryEntry, baseId, courseDirectory } from './courseDirectory.js';
import { CourseDoc } from './courses.js';
import { sameName } from './courseNames.js';
import { HttpError } from './http.js';
import { isValidPostcode, normalisePostcode } from './profile.js';
import { TEE_KEYS, TeeKey, eventReadiness, teeReady } from './tees.js';

// Looks up a course's scorecard in the course API once and saves it to the
// Course List (docs/adr/0002). Everything it learns is kept in courseApi/,
// which clients can't write, so nothing is ever asked twice:
//
//   usage               requests used and left this month
//   lookup-{course id}  the club matched, its courses and their Tees
//   player-{uid}        new lookups a player started today
//   area-{...}          the clubs around a point (scripts/import-api-courses.ts)

const store = () => db.collection('courseApi');
export const LOOKUPS_PER_DAY = 5;
const LEASE_MS = 30_000;
const NEARBY_MILES = 3;

// Replaceable parts, for the tests and the import script.
export interface Deps {
  fetch?: typeof fetch;
  now?: () => number;
  mayRequest?: () => boolean; // asked before each request; false stops
}
const clock = (deps: Deps) => (deps.now ?? Date.now)();

export class ApiWait extends Error {
  constructor(public seconds: number, public sent = false) { super('Too many requests this minute.'); }
}
export class ApiStopped extends Error {
  constructor(public reason: 'limit' | 'down' | 'budget') { super(`Course API stopped: ${reason}`); }
}
class NeedsRequest extends Error {}

// --- Requests ---

const monthOf = (now: number) => new Date(now).toISOString().slice(0, 7);

// Counts a request before it's made, so many at once can't pass the limits.
async function reserve(now: number) {
  const ref = store().doc('usage');
  await db.runTransaction(async (tx) => {
    const u = (await tx.get(ref)).data() ?? {};
    const over = u.resetAt ? u.resetAt <= now : u.month !== undefined && u.month !== monthOf(now);
    const used = over ? 0 : u.used ?? 0;
    const limit = u.limit ?? PER_MONTH;
    const remaining = over ? limit : u.remaining ?? limit - used;
    if (remaining <= 0) throw new ApiStopped('limit');
    const recent = (u.recent ?? []).filter((t: number) => t > now - 60_000);
    const until = Math.max(u.blockedUntil ?? 0, recent.length >= PER_MINUTE ? recent[recent.length - PER_MINUTE] + 60_000 : 0);
    if (until > now) throw new ApiWait(Math.ceil((until - now) / 1000));
    tx.set(ref, {
      limit, used: used + 1, remaining: remaining - 1, month: monthOf(now), resetAt: over ? null : u.resetAt ?? null,
      recent: [...recent, now], updatedAt: new Date(now).toISOString(),
    });
  });
}

type Ask = (path: string) => Promise<any | null>; // null: the API has no such thing

function asker(deps: Deps): Ask {
  return async (path) => {
    const key = process.env.RAPIDAPI_KEY?.trim();
    if (!key) throw new ApiStopped('down');
    if (deps.mayRequest && !deps.mayRequest()) throw new ApiStopped('budget');
    await reserve(clock(deps));
    const answer = await callApi(path, key, clock(deps), deps.fetch);
    const { limits } = answer;
    const known = {
      ...(limits ? { ...limits, used: Math.max(0, limits.limit - limits.remaining) } : {}),
      ...(answer.kind === 'month' ? { remaining: 0 } : {}),
      ...(answer.kind === 'minute' ? { blockedUntil: clock(deps) + answer.seconds * 1000 } : {}),
    };
    if (Object.keys(known).length) await store().doc('usage').set(known, { merge: true });
    switch (answer.kind) {
      case 'ok': return answer.json;
      case 'missing': return null;
      case 'minute': throw new ApiWait(answer.seconds, true);
      case 'month': throw new ApiStopped('limit');
      default: throw new ApiStopped('down');
    }
  };
}
const savedOnly: Ask = async () => { throw new NeedsRequest(); };

// --- One club, step by step ---

export interface Target { key: string; name: string; lat: number; lng: number; postcode?: string; several: boolean }

interface Saved {
  club?: ApiClub | null;                // null: the API has no clear match
  courses?: ApiCourse[];                // without their holes
  cards?: Record<string, ApiCourse>;    // with them
}

const lookupRef = (key: string) => store().doc(`lookup-${key}`);

async function clubOf(t: Target, saved: Saved, ref: DocumentReference, ask: Ask): Promise<ApiClub | null> {
  if (saved.club === undefined) {
    const json = await ask(`/clubs/nearby?lat=${t.lat}&lng=${t.lng}&radius_miles=${NEARBY_MILES}&per_page=20`);
    saved.club = matchClub(t, parseClubs(json));
    await ref.set({ club: saved.club, name: t.name }, { merge: true });
  }
  return saved.club ?? null;
}

async function optionsOf(t: Target, saved: Saved, ref: DocumentReference, ask: Ask) {
  const club = await clubOf(t, saved, ref, ask);
  if (!club) return { several: false, options: [] as Option[] };
  if (!saved.courses) {
    saved.courses = parseClubCourses(await ask(`/clubs/${encodeURIComponent(club.id)}`));
    await ref.set({ courses: saved.courses }, { merge: true });
  }
  const found = courseOptions(saved.courses, club.name, t.name);
  return { ...found, several: found.several || t.several };
}

async function cardOf(apiIds: string[], saved: Saved, ref: DocumentReference, ask: Ask): Promise<{ sure: Scorecard | null; prefill: Prefill }> {
  const listings: ApiCourse[] = [];
  for (const apiId of apiIds) {
    if (!saved.cards?.[apiId]) {
      const course = parseCourse(await ask(`/courses/${encodeURIComponent(apiId)}`)) ?? { id: apiId, name: '', holes: null, tees: [] };
      saved.cards = { ...saved.cards, [apiId]: course };
      await ref.set({ cards: { [apiId]: course } }, { merge: true });
    }
    listings.push(saved.cards[apiId]);
  }
  return readScorecard(...listings);
}

// Runs `work` from what's saved. Only if that isn't enough does it take the
// course's lease and make requests; whoever comes second is told to wait, and
// then finds the first one's answers saved.
async function withRequests<T>(key: string, deps: Deps, starter: string | null, work: (saved: Saved, ref: DocumentReference, ask: Ask) => Promise<T>): Promise<T> {
  const ref = lookupRef(key);
  try {
    return await work(((await ref.get()).data() ?? {}) as Saved, ref, savedOnly);
  } catch (err) {
    if (!(err instanceof NeedsRequest)) throw err;
  }
  const now = clock(deps);
  const lease = now + LEASE_MS;
  const saved = await db.runTransaction(async (tx) => {
    const playerRef = starter ? store().doc(`player-${starter}`) : null;
    const [snap, player] = await Promise.all([tx.get(ref), playerRef ? tx.get(playerRef) : null]);
    if ((snap.get('leaseUntil') ?? 0) > now) throw new ApiWait(2);
    // Only starting a course counts, not carrying on with one.
    if (playerRef && !snap.exists) {
      const day = new Date(now).toISOString().slice(0, 10);
      const count = player!.get('day') === day ? player!.get('count') : 0;
      if (count >= LOOKUPS_PER_DAY) throw new ApiStopped('limit');
      tx.set(playerRef, { day, count: count + 1 });
    }
    tx.set(ref, { leaseUntil: lease }, { merge: true });
    return (snap.data() ?? {}) as Saved;
  });
  try {
    return await work(saved, ref, asker(deps));
  } finally {
    await ref.set({ leaseUntil: 0 }, { merge: true }).catch(() => {});
  }
}

// --- Saving to the Course List ---

const partId = (t: Target, o: Option) => `${t.key}-${slug(o.label || o.name)}`;

// The same course already in the list under another id: typed in by hand, or
// one of the club's courses under the map's own name for it.
async function listedTwin(id: string, name: string, t: Target): Promise<string | null> {
  const snap = await db.collection('courses').get();
  const twin = snap.docs.find((d) => {
    const c = d.data() as CourseDoc;
    if (d.id === id || c.holes !== 18) return false;
    const near = c.lat !== undefined && c.lng !== undefined && metresBetween({ lat: c.lat, lng: c.lng }, t) <= 2_000;
    return (near || baseId(d.id) === t.key) && sameName(c.name, name);
  });
  return twin?.id ?? null;
}

async function saveScorecard(id: string, name: string, t: Target, card: Scorecard): Promise<string> {
  const listed = await db.collection('courses').doc(id).get();
  const at = listed.exists ? id : (await listedTwin(id, name, t)) ?? id;
  const ref = db.collection('courses').doc(at);
  const changed = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const now = new Date().toISOString();
    if (!snap.exists) {
      const postcode = t.postcode && isValidPostcode(t.postcode) ? normalisePostcode(t.postcode) : undefined;
      const doc: CourseDoc = {
        name: name.slice(0, 120), holes: 18, pars: card.pars, checked: true, source: 'api', tees: card.tees,
        ...(postcode ? { postcode } : {}), lat: t.lat, lng: t.lng,
        addedBy: 'api', addedByName: 'the course API', createdAt: now, checkedBy: 'api', checkedAt: now,
      };
      tx.set(ref, doc);
      return false; // no rounds there yet
    }
    const changes = mergeScorecard(snap.data() as CourseDoc, card);
    if (!changes) return false;
    tx.update(ref, { ...changes, ...(changes.checked ? { checkedBy: 'api', checkedAt: now } : {}) });
    return !changes.apiVersion;
  });
  if (changed) await refreshBoards(); // rounds waiting there may have points now
  return at;
}

const partName = (t: Target, o: Option) => (sameName(o.name, t.name) || !o.name ? t.name : labelOf(o.name, t.name) === o.label && o.name.toLowerCase().includes(t.name.toLowerCase()) ? o.name : `${t.name} — ${o.name}`);

// --- The player's lookup (POST /api/courses 'lookup') ---

export type LookupResult =
  | { status: 'found'; id: string }
  | { status: 'choose'; courses: { id: string; name: string }[] }
  | { status: 'wait'; seconds: number }
  | { status: 'form'; reason: 'not-found' | 'limit' | 'down'; prefill?: Prefill };

const ID = /^[A-Za-z0-9_-]{1,128}$/;

export function targetFor(entry: DirectoryEntry): Target {
  return { key: entry.id, name: entry.name, lat: entry.lat, lng: entry.lng, postcode: entry.postcode, several: entry.several };
}

// `limited` is the player to count new lookups for; admins pass null.
export async function lookupCourse(limited: string | null, body: any, deps: Deps = {}): Promise<LookupResult> {
  const { courseId, tee, choice } = body ?? {};
  if (typeof courseId !== 'string' || !ID.test(courseId)) throw new HttpError(400, 'courseId is required.');
  if (tee !== undefined && !TEE_KEYS.includes(tee)) throw new HttpError(400, "tee must be 'men' or 'women'.");
  if (choice !== undefined && (typeof choice !== 'string' || !ID.test(choice))) throw new HttpError(400, 'choice is not valid.');

  const done = (c: CourseDoc | undefined) => !!c && (tee ? teeReady(c, tee as TeeKey) : true);
  const listed = (await db.collection('courses').doc(courseId).get()).data() as CourseDoc | undefined;
  if (done(listed)) return { status: 'found', id: courseId };

  // The name and place come from our own data, never from the request.
  let entry: DirectoryEntry | undefined;
  try {
    entry = courseDirectory().get(baseId(courseId));
  } catch (err) {
    console.error('The Course Directory could not be read:', err);
    return { status: 'form', reason: 'down' };
  }
  if (!entry && !listed) throw new HttpError(404, 'That course is not in the Course Directory or the Course List.');
  if (!entry && (listed!.lat === undefined || listed!.lng === undefined)) return { status: 'form', reason: 'not-found' };
  if (entry?.short && !listed || listed && listed.holes !== 18) return { status: 'form', reason: 'not-found' };
  const target: Target = entry ? targetFor(entry) : { key: courseId, name: listed!.name, lat: listed!.lat!, lng: listed!.lng!, several: false };

  try {
    return await withRequests(target.key, deps, limited, async (saved, ref, ask): Promise<LookupResult> => {
      const { several, options } = await optionsOf(target, saved, ref, ask);
      let option: Option | undefined;
      if (!several) option = options[0];
      else if (choice) option = options.find((o) => partId(target, o) === choice);
      else if (listed) option = options.find((o) => partId(target, o) === courseId || sameName(o.name, listed.name));
      else if (courseId !== target.key) option = options.find((o) => partId(target, o) === courseId);
      else if (options.length > 0) return { status: 'choose', courses: options.map((o) => ({ id: partId(target, o), name: o.name })) };
      if (!option) return { status: 'form', reason: 'not-found' };

      const { sure, prefill } = await cardOf(option.apiIds, saved, ref, ask);
      const form: LookupResult = { status: 'form', reason: 'not-found', ...(prefill.pars ? { prefill } : {}) };
      if (!sure) return form;
      const id = await saveScorecard(
        listed ? courseId : several ? partId(target, option) : target.key,
        several ? partName(target, option) : target.name, target, sure,
      );
      return done((await db.collection('courses').doc(id).get()).data() as CourseDoc) ? { status: 'found', id } : form;
    });
  } catch (err) {
    if (err instanceof ApiWait) return { status: 'wait', seconds: err.seconds };
    if (err instanceof ApiStopped) return { status: 'form', reason: err.reason === 'limit' ? 'limit' : 'down' };
    throw err;
  }
}

// --- Many at once (scripts/import-api-courses.ts) ---

export interface ImportOptions { near: { lat: number; lng: number }; radiusMiles: number; maxRequests: number }
export interface ImportReport {
  planned: DirectoryEntry[];                                 // still to look up, nearest first
  mostRequests: number;
  requests: number;
  saved: string[]; missingTee: string[]; notFound: string[]; notReached: string[];
  stopped: string | null;
}
const METRES_PER_MILE = 1609.344;

export async function importCourses(opts: ImportOptions, apply: boolean, deps: Deps & { sleep?: (ms: number) => Promise<unknown>; log?: (line: string) => void } = {}): Promise<ImportReport> {
  const { near, radiusMiles, maxRequests } = opts;
  const list = new Map((await db.collection('courses').get()).docs.map((d) => [d.id, d.data() as CourseDoc]));
  const planned = [...courseDirectory().values()]
    .filter((e) => !e.short && !/\(closed\)/i.test(e.name) && metresBetween(near, e) <= radiusMiles * METRES_PER_MILE)
    .filter((e) => !(list.has(e.id) && eventReadiness(list.get(e.id)!).ready))
    .sort((a, b) => metresBetween(near, a) - metresBetween(near, b));
  const report: ImportReport = {
    planned, mostRequests: planned.length ? Math.min(maxRequests, 1 + planned.length * 2) : 0,
    requests: 0, saved: [], missingTee: [], notFound: [], notReached: [], stopped: null,
  };
  if (!apply || !planned.length) return report;

  const log = deps.log ?? (() => {});
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const counted: Deps = {
    ...deps,
    mayRequest: () => {
      if (report.requests >= maxRequests) return false;
      report.requests += 1;
      return true;
    },
  };
  // A request held back by our own per-minute limit was never sent, so it
  // isn't counted.
  const patiently = async <T>(work: () => Promise<T>): Promise<T> => {
    for (;;) {
      const before = report.requests;
      try { return await work(); } catch (err) {
        if (!(err instanceof ApiWait)) throw err;
        if (!err.sent && report.requests > before) report.requests -= 1;
        log(`  waiting ${err.seconds}s (${PER_MINUTE} requests a minute)`);
        await sleep(err.seconds * 1000);
      }
    }
  };

  try {
    const areaRef = store().doc(`area-${near.lat}_${near.lng}_${radiusMiles}`.replace(/[^\w.-]/g, ''));
    let clubs = (await areaRef.get()).get('clubs') as ApiClub[] | undefined;
    if (!clubs) {
      const json = await patiently(() => asker(counted)(`/clubs/nearby?lat=${near.lat}&lng=${near.lng}&radius_miles=${radiusMiles}&per_page=50`));
      clubs = parseClubs(json);
      await areaRef.set({ clubs });
    }
    // The API gives 50 clubs at most, so past the furthest it can't tell us
    // that a course is missing.
    const reach = clubs.length < 50 ? Infinity : Math.max(...clubs.map((c) => metresBetween(near, c as { lat: number; lng: number }))) - 2_000;

    for (const entry of planned) {
      const t = targetFor(entry);
      const ref = lookupRef(t.key);
      if ((await ref.get()).get('club') === undefined) {
        const club = matchClub(t, clubs);
        if (!club && metresBetween(near, entry) > reach) { report.notReached.push(entry.name); continue; }
        await ref.set({ club, name: t.name }, { merge: true });
      }
      const cards = await patiently(() => withRequests(t.key, counted, null, async (saved, r, ask) => {
        const { several, options } = await optionsOf(t, saved, r, ask);
        const out: { id: string; name: string; sure: Scorecard | null }[] = [];
        for (const o of options) {
          out.push({ id: several ? partId(t, o) : t.key, name: several ? partName(t, o) : t.name, sure: (await cardOf(o.apiIds, saved, r, ask)).sure });
        }
        return out;
      }));
      const sure = cards.filter((c) => c.sure);
      if (!sure.length) { report.notFound.push(entry.name); log(`- ${entry.name}: no clear scorecard`); continue; }
      for (const c of sure) {
        const id = await saveScorecard(c.id, c.name, t, c.sure!);
        const doc = (await db.collection('courses').doc(id).get()).data() as CourseDoc;
        const missing = eventReadiness(doc).missing;
        if (missing.length) report.missingTee.push(`${doc.name}: ${missing.join(', ')}`);
        else report.saved.push(doc.name);
        log(`+ ${doc.name}${missing.length ? ` (still needs ${missing.join(', ')})` : ''}`);
      }
    }
  } catch (err) {
    if (!(err instanceof ApiStopped)) throw err;
    report.stopped = err.reason === 'budget' ? `Reached --max-requests ${maxRequests}.`
      : err.reason === 'limit' ? "This month's requests have run out." : 'The course API is not answering, or RAPIDAPI_KEY is missing.';
  }
  return report;
}
