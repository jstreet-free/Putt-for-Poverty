import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { completeStrokeIndex, holesOfCourse, parseHoles } from '../src/lib/courseHoles';
import { parseDirectory } from '../src/lib/courseDirectory';
import { isBlankDraft, teeDraft, withMapStrokeIndex } from '../src/components/admin/TeeEditor';

const SI = [10, 6, 16, 8, 2, 12, 4, 14, 18, 15, 7, 3, 11, 1, 9, 13, 5, 17];
const start = { id: 'osm-way-1', name: 'Club', town: '', area: '', postcode: '', lat: 52, lng: -1, short: false };

test('rows become pars per hole, leaving out the ones the map lacks', () => {
  const [c] = parseHoles({ courses: [['osm-way-1', '', '4053', SI]] });
  assert.deepEqual(c.holePars, { 1: 4, 3: 5, 4: 3 });
  assert.deepEqual(c.menSi, SI);
  assert.equal(c.womenSi, undefined);
  assert.deepEqual(parseHoles({ courses: ['junk', ['osm-way-2', '', 'x']] }), []);
  assert.deepEqual(parseHoles(null), []);
});

test('a stroke index with a gap or a repeat is not used', () => {
  const asRecord = (list: number[]) => Object.fromEntries(list.map((n, i) => [i + 1, n]));
  assert.deepEqual(completeStrokeIndex(asRecord(SI)), SI);
  assert.equal(completeStrokeIndex(asRecord(SI.slice(0, 17))), undefined);
  assert.equal(completeStrokeIndex(asRecord([...SI.slice(0, 17), 1])), undefined);
});

test("a club's courses are all found, and no other club's", () => {
  const all = parseHoles({ courses: [
    ['osm-way-1-west', 'Club — West', '4'], ['osm-way-1-east', 'Club — East', '5'], ['osm-way-12', '', '3'],
  ] });
  assert.deepEqual(holesOfCourse(all, start).map((c) => c.name), ['Club — West', 'Club — East']);
});

test("the map's stroke index fills an empty tee only, and alone doesn't count as a tee", () => {
  const empty = teeDraft(undefined, Array(18).fill(4));
  const filled = withMapStrokeIndex(empty, SI);
  assert.deepEqual(filled.strokeIndex.map(Number), SI);
  assert.equal(isBlankDraft(filled), true); // so an admin can still save just the pars
  assert.equal(isBlankDraft({ ...filled, slope: '128' }), false);
  const typed = { ...empty, strokeIndex: empty.strokeIndex.map((s, i) => (i === 0 ? '5' : s)) };
  assert.equal(withMapStrokeIndex(typed, SI), typed);
  assert.equal(withMapStrokeIndex(empty, undefined), empty);
});

test('the shipped holes belong to directory courses and look like golf', () => {
  const read = (f: string) => JSON.parse(fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8'));
  const raw = read('uk-course-holes.json');
  const holes = parseHoles(raw);
  assert.equal(holes.length, raw.courses.length, 'every row parses');
  assert.equal(new Set(holes.map((h) => h.id)).size, holes.length, 'ids are unique');
  const ids = new Set(parseDirectory(read('uk-golf-courses.json')).map((c) => c.id));
  assert.ok(holes.every((h) => ids.has(h.id.match(/^osm-(way|relation)-\d+/)![0])));
  const full = holes.filter((h) => Object.keys(h.holePars).length === 18);
  assert.ok(full.length > 400, `only ${full.length} full courses`);
  for (const h of full) {
    const total = Object.values(h.holePars).reduce((a, b) => a + b, 0);
    assert.ok(total >= 54 && total <= 76, `${h.id} is par ${total}`);
  }
  // The Belfry's Brabazon course, par 72.
  const brabazon = holes.find((h) => h.name.includes('Brabazon'))!;
  assert.equal(Object.values(brabazon.holePars).reduce((a, b) => a + b, 0), 72);
});
