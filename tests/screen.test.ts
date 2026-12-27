import type { SatRec } from 'satellite.js';
import { expect, test } from 'vitest';
import { grade, parseSocrates } from '../job/grade.ts';
import { screen, type Hit } from '../job/screener.ts';
import { sameFleet, summarise } from '../job/summary.ts';
import { closest, dot, maxProbability, minus, state, type State } from '../shared/encounter.ts';
import { toRecord } from '../shared/orbit.ts';
import type { SpaceObject } from '../shared/types.ts';

const T0 = Date.parse('2026-12-28T00:00:00Z'), H = 3600e3;
const obj = (id: number, x: Partial<SpaceObject> = {}): SpaceObject => ({ id, name: `SAT-${id}`, intl: '', epoch: '2026-12-28T01:00:00', meanMotion: 15.1, ecc: 0.0001, inc: 50, raan: 10, argp: 0, ma: 0, bstar: 0, ndot: 0, nddot: 0, type: 'PAY', owner: 'US', launch: '', ops: '+', ...x });

test('finds exactly what checking every pair finds, in a crowded shell', async () => {
  let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const recs = Array.from({ length: 260 }, (_, i) => toRecord(obj(1000 + i, { meanMotion: 14.35 + rnd() * 0.012, ecc: rnd() * 0.001, inc: 60 + rnd() * 60, raan: rnd() * 360, argp: rnd() * 360, ma: rnd() * 360 })));
  const want: string[] = [], step = 5000, name = (i: number, j: number, t: number) => `${Math.min(i, j)}-${Math.max(i, j)}@${Math.round(t / 100)}`;
  let prev: Uint8Array | undefined;
  for (let t = T0; t <= T0 + 3 * H; t += step) {
    const S = recs.map((r) => state(r, t)!), open = new Uint8Array(recs.length ** 2);
    for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) {
      const k = i * S.length + j, r = minus(S[i], S[j]);
      open[k] = +(dot(r, r.slice(3)) > 0);
      if (prev && !prev[k] && open[k] && Math.hypot(r[0], r[1], r[2]) < 100) { const c = closest(recs[i], recs[j], t - step, t); if (c && c.d < 5) want.push(name(i, j, c.t)); }
    }
    prev = open;
  }
  const got = (await screen(recs, T0, T0 + 3 * H)).map((h) => name(h[0], h[1], h[2]));
  expect(want.length).toBeGreaterThan(20);
  expect(got.sort()).toEqual(want.sort());
}, 30e3);

test('finds a planted collision', async () => {
  const hits = await screen([obj(1, { inc: 50 }), obj(2, { inc: 97 })].map(toRecord), T0, T0 + 2 * H);
  expect(hits.some((h) => Math.abs(h[2] - (T0 + H)) < 2000 && h[4] > 5)).toBe(true);
});

test('one bad orbit does not stop the rest', async () => {
  const hits = await screen([obj(1, { inc: 50 }), obj(3, { meanMotion: 17.5, bstar: 0.5 }), obj(2, { inc: 97 })].map(toRecord), T0, T0 + 2 * H);
  expect(hits.some((h) => h[0] === 0 && h[1] === 2)).toBe(true);
});

test('maximum probability: bounds, scaling and overlap', () => {
  const a: State = [7000, 0, 0, 0, 7.5, 0], b = (d: number): State => [7000 + d, 0, 0, 0, 0, 7.5];
  const p = maxProbability(a, b(1), 2), circle = 4 / (Math.E * 1000 ** 2);
  expect(p).toBeGreaterThanOrEqual(circle); expect(p).toBeLessThanOrEqual(3 * circle);
  expect(maxProbability(a, b(2), 2)).toBeCloseTo(p / 4, 12);
  expect(maxProbability(a, b(0.001), 2)).toBe(1);
});

test('fleet rule', () => {
  expect(sameFleet(obj(1, { name: 'STARLINK-1' }), obj(2, { name: 'STARLINK-2' }))).toBe(true);
  expect(sameFleet(obj(1, { name: 'STARLINK-1' }), obj(2, { name: 'STARLINK-2', ops: '-' }))).toBe(false);
  expect(sameFleet(obj(1, { name: 'STARLINK-1' }), obj(2, { name: 'KUIPER-2' }))).toBe(false);
  expect(sameFleet(obj(1, { name: 'COSMOS 1' }), obj(2, { name: 'COSMOS 2' }))).toBe(false);
});

const world = () => {
  const objects = [obj(1, { name: 'JUNK DEB', type: 'DEB', inc: 97 }), obj(2), obj(3, { name: 'SAT-3' })], recs = objects.map(toRecord), c = closest(recs[0], recs[1], T0 + H - 5000, T0 + H + 5000)!;
  return { objects, recs, c, hits: [[0, 1, c.t, c.d, c.v, 500], [1, 2, c.t, 0.2, 3, 500], [1, 2, c.t, 0.001, 0.001, 500]] as Hit[] };
};

test('summary separates formation and fleet pairs, and puts the satellite first', () => {
  const { objects, recs, hits } = world(), s = summarise(objects, recs, hits, { screenedAt: '', catalogAt: '', from: T0, to: T0 + H });
  expect(s.totals).toMatchObject({ all: 3, formation: 1, sameFleet: 1, listed: 1 });
  expect(s.events).toHaveLength(1);
  expect(s.events[0].slice(0, 2)).toEqual([2, 1]);
  expect(s.bands[5]).toBe(1);
});

const line = (rec: SatRec, other: SatRec, t: number, d: number, shift = 0) => { const age = (r: SatRec) => (t / 86400e3 + 2440587.5 - r.jdsatepoch + shift).toFixed(3); return `1,JUNK [-],${age(rec)},2,SAT-2 [+],${age(other)},${new Date(t).toISOString().slice(0, -1).replace('T', ' ')},${d.toFixed(3)},11.000,1.0E-06,0.1`; };
const HEAD = 'NORAD_CAT_ID_1,OBJECT_NAME_1,DSE_1,NORAD_CAT_ID_2,OBJECT_NAME_2,DSE_2,TCA,TCA_RANGE,TCA_RELATIVE_SPEED,MAX_PROB,DILUTION';

test('grading counts a match, a miss, and leaves re-measured orbits out of the score', () => {
  const { objects, recs, c, hits } = world(), row = (t: number, shift = 0) => line(recs[0], recs[1], t, c.d, shift);
  const g = grade(objects, recs, hits, parseSocrates([HEAD, row(c.t), row(c.t + 600e3), row(c.t, 0.5)].join('\n')), T0, T0 + 2 * H, 'now', 'then');
  expect(g).toMatchObject({ compared: 2, found: 1 });
  expect(g.missed).toHaveLength(1);
  expect(g.history).toHaveLength(1);
  expect(() => grade(objects, recs, hits, parseSocrates([HEAD, row(c.t, 0.5)].join('\n')), T0, T0 + 2 * H, '', '')).toThrow('nothing to grade');
});

test('refuses a cut-off list', () => { expect(() => parseSocrates(HEAD + '\n1,JUNK [-],0.1')).toThrow('cut off'); });
