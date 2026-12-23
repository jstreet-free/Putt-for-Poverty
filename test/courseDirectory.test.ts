import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  DirectoryCourse, matchScore, normalise, parseDirectory, placeLabel, searchDirectory,
} from '../src/lib/courseDirectory';

const course = (over: Partial<DirectoryCourse>): DirectoryCourse => ({
  id: 'osm-way-1', name: 'Test Golf Club', town: '', area: '', postcode: '', lat: 52.5, lng: -1.9, short: false, ...over,
});

const LIST = [
  course({ id: 'osm-way-1', name: 'Old Course', town: 'St Andrews', area: 'Fife', postcode: 'KY16 9XL', lat: 56.35, lng: -2.81 }),
  course({ id: 'osm-way-2', name: 'Old Course', town: 'Troon', area: 'South Ayrshire', lat: 55.52, lng: -4.64 }),
  course({ id: 'osm-way-3', name: 'The Belfry', town: 'Bodymoor Heath', area: 'North Warwickshire', lat: 52.56, lng: -1.74 }),
  course({ id: 'osm-way-4', name: 'Handsworth Golf Club', town: 'Birmingham', postcode: 'B20 1NP', lat: 52.53, lng: -1.95 }),
  course({ id: 'osm-way-5', name: 'Pype Hayes Golf Course', town: 'Walmley', area: 'Birmingham', lat: 52.53, lng: -1.81 }),
  course({ id: 'osm-way-6', name: 'Harborne Church Farm 9 Hole Golf Course', town: 'Harborne', area: 'Birmingham', lat: 52.45, lng: -1.96, short: true }),
  course({ id: 'osm-way-7', name: 'Clwb Golff Abersoch', town: 'Abersoch', area: 'Gwynedd', lat: 52.82, lng: -4.5 }),
  course({ id: 'osm-way-8', name: "St George's Hill Golf Club", town: 'Weybridge', area: 'Elmbridge', lat: 51.36, lng: -0.46 }),
  course({ id: 'osm-way-9', name: 'Bude & North Cornwall Golf Club', town: 'Bude', area: 'Cornwall', lat: 50.83, lng: -4.55 }),
];
const names = (hits: { course: DirectoryCourse }[]) => hits.map((h) => `${h.course.name} (${h.course.town})`);

test('normalising drops case, accents, apostrophes and treats & as "and"', () => {
  assert.equal(normalise("St. George's Hill"), 'st georges hill');
  assert.equal(normalise('Bude & North Cornwall'), 'bude and north cornwall');
  assert.equal(normalise('Côte'), 'cote');
});

test('golf, club, the and the like are optional words', () => {
  assert.deepEqual(names(searchDirectory(LIST, 'belfry golf club')), ['The Belfry (Bodymoor Heath)']);
  assert.deepEqual(names(searchDirectory(LIST, 'the belfry')), ['The Belfry (Bodymoor Heath)']);
  assert.deepEqual(names(searchDirectory(LIST, 'abersoch golf club')), ['Clwb Golff Abersoch (Abersoch)']);
});

test('words can be the start of a word, in any order', () => {
  assert.deepEqual(names(searchDirectory(LIST, 'pype')), ['Pype Hayes Golf Course (Walmley)']);
  assert.deepEqual(names(searchDirectory(LIST, 'hayes pype')), ['Pype Hayes Golf Course (Walmley)']);
  assert.deepEqual(names(searchDirectory(LIST, "st georges")), ["St George's Hill Golf Club (Weybridge)"]);
  assert.deepEqual(names(searchDirectory(LIST, 'bude and north')), ['Bude & North Cornwall Golf Club (Bude)']);
});

test('the town, area or postcode tells apart courses with the same name', () => {
  assert.deepEqual(names(searchDirectory(LIST, 'old course st andrews')), ['Old Course (St Andrews)']);
  assert.deepEqual(names(searchDirectory(LIST, 'old course troon')), ['Old Course (Troon)']);
  assert.deepEqual(names(searchDirectory(LIST, 'old course fife')), ['Old Course (St Andrews)']);
  assert.deepEqual(names(searchDirectory(LIST, 'b20')), ['Handsworth Golf Club (Birmingham)']);
  assert.deepEqual(names(searchDirectory(LIST, 'b201np')), ['Handsworth Golf Club (Birmingham)']);
});

test('a match in the name ranks above a match on the place', () => {
  const hits = names(searchDirectory(LIST, 'birmingham'));
  assert.ok(hits.length >= 2);
  assert.equal(matchScore('birmingham', LIST[4]) < matchScore('handsworth', LIST[3]), true);
});

test('the Event Week hides courses marked as under 18 holes', () => {
  assert.ok(names(searchDirectory(LIST, 'harborne')).length === 1);
  assert.deepEqual(names(searchDirectory(LIST, 'harborne', { eventWeek: true })), []);
});

test('courses already in the Course List are left out', () => {
  assert.deepEqual(names(searchDirectory(LIST, 'belfry', { exclude: new Set(['osm-way-3']) })), []);
});

test('near me with nothing typed offers the courses close by, nearest first', () => {
  const nearPype = { lat: 52.531, lng: -1.81 };
  const hits = searchDirectory(LIST, '', { near: nearPype });
  assert.equal(hits[0].course.name, 'Pype Hayes Golf Course');
  assert.ok(hits.every((h) => (h.distance ?? 0) <= 25_000));
  assert.ok(!names(hits).some((n) => n.includes('Troon')));
  assert.deepEqual(searchDirectory(LIST, ''), []);
});

test('nothing matches a word that starts none of the course words', () => {
  assert.deepEqual(searchDirectory(LIST, 'wentworth'), []);
  assert.equal(matchScore('elfry', LIST[2]), 0);
});

test('placeLabel joins the town and area', () => {
  assert.equal(placeLabel(LIST[0]), 'St Andrews, Fife');
  assert.equal(placeLabel(LIST[3]), 'Birmingham');
});

test('parseDirectory reads rows and skips broken ones', () => {
  const parsed = parseDirectory({ courses: [
    ['osm-way-1', 'A Course', 'Town', '', 'B1 1AA', 52, -1, 0],
    ['osm-way-2', 'No Point', 'Town', '', '', null, null, 0],
    'junk',
  ] });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].postcode, 'B1 1AA');
  assert.deepEqual(parseDirectory(null), []);
});

test('the shipped UK list covers the country and finds well-known courses', () => {
  const json = JSON.parse(fs.readFileSync(new URL('../public/uk-golf-courses.json', import.meta.url), 'utf8'));
  const all = parseDirectory(json);
  assert.ok(all.length > 2000, `only ${all.length} courses`);
  assert.equal(new Set(all.map((c) => c.id)).size, all.length, 'ids are unique');
  assert.ok(all.every((c) => /^osm-(way|relation)-\d+$/.test(c.id)));
  // Inside the UK, give or take the islands.
  assert.ok(all.every((c) => c.lat > 49.8 && c.lat < 61 && c.lng > -8.7 && c.lng < 2));
  for (const [query, expected] of [
    ['belfry', 'The Belfry'],
    ['old course st andrews', 'Old Course'],
    ['handsworth golf club', 'Handsworth Golf Club'],
    ['royal birkdale', 'Royal Birkdale Golf Club'],
  ]) {
    const hits = searchDirectory(all, query);
    assert.ok(hits.some((h) => h.course.name === expected), `"${query}" found ${names(hits).join('; ')}`);
  }
});
