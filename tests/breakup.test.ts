import { expect, test } from 'vitest';
import { debris2009 } from '../job/catalog.ts';
import { SHATTER, crossing, dice, energy, orbitOf, pieceCount, placeOf, shatter } from '../shared/breakup.ts';
import { DAY, YEAR, follow } from '../shared/decay.ts';
import type { State } from '../shared/encounter.ts';
import type { SpaceObject } from '../shared/types.ts';
import { REAL, atRisk, canCrash, link, makeCrash, readSetup } from '../src/lab.ts';
import { FIRST, LAST, LENGTH, filmAt, markAt } from '../src/scene/film.ts';
import { SHELLS, TIMES, simulate } from '../src/workers/breakup.ts';

const crash = makeCrash({ id: REAL, kg: 0, hitKg: 0, kms: 0, seed: 1 }, () => undefined)!, sim = simulate(crash, 1500);

test('piece counts follow the published NASA law', () => {
  // N = 0.1 x M^0.75 x L^-1.71, with the whole mass when the target shatters
  expect(energy(900, 556, 11.58)).toBeGreaterThan(SHATTER);
  expect(pieceCount(900, 556, 11.58, 0.1)).toBeCloseTo(0.1 * 1456 ** 0.75 * 0.1 ** -1.71, 0);
  // Below 40 J/g only the hit's own energy counts: M = impactor mass x speed squared, in kg and km/s
  expect(energy(11110, 0.05, 10)).toBeLessThan(SHATTER);
  expect(pieceCount(11110, 0.05, 10, 0.1)).toBeCloseTo(0.1 * (0.05 * 100) ** 0.75 * 0.1 ** -1.71, 2);
});

test('a breakup keeps mass and momentum, and the same seed gives the same pieces', () => {
  const run = () => shatter({ kg: 900, type: 'PAY' }, { kg: 556, type: 'PAY' }, 11.6, 0.05, 7), pieces = run();
  expect(run()).toEqual(pieces);
  for (const [from, kg] of [[0, 900], [1, 556]]) {
    const own = pieces.filter((p) => p.from === from), mass = own.reduce((n, p) => n + p.kg, 0);
    expect(mass).toBeLessThanOrEqual(kg * 1.001);
    for (const c of [0, 1, 2]) expect(Math.abs(own.reduce((n, p) => n + p.kg * p.dv[c], 0) / mass)).toBeLessThan(1e-6);
  }
});

test('orbit to position and back again', () => {
  const s: State = [7000, 300, -1200, 1.1, 6.2, 3.9], o = orbitOf(s)!, back = placeOf(o);
  s.forEach((v, i) => expect(back[i]).toBeCloseTo(v, 6));
  const other = crossing(s, 9);
  expect(Math.hypot(other[3] - s[3], other[4] - s[4], other[5] - s[5])).toBeCloseTo(9, 6);
});

test('lower and lighter pieces come down first, and a clean orbit stays', () => {
  const at = (km: number, am: number) => follow({ a: 6378 + km, e: 0.001, i: 1.3, raan: 0, argp: 0, m: 0, am }, [0, YEAR, 40 * YEAR], 2009).end;
  expect(at(300, 0.1)).toBeLessThan(at(500, 0.1));
  expect(at(500, 0.5)).toBeLessThan(at(500, 0.05));
  expect(at(300, 0.01) / DAY).toBeGreaterThan(20); // a typical satellite at 300 km lasts weeks to months
  expect(at(300, 0.01) / DAY).toBeLessThan(400);
  expect(at(1400, 0.01)).toBe(Infinity);
});

test('a piece thrown into the ground burns up within one lap, never lives forever', () => {
  const t = follow({ a: 4438, e: 0.877, i: 1.5, raan: 0, argp: 0, m: Math.PI, am: 0.1 }, [0, DAY, YEAR], 2009);
  expect(t.end).toBeGreaterThan(0); expect(t.end).toBeLessThan(6000);
  expect([...t.a, ...t.e].every(Number.isFinite)).toBe(true);
});

test('the 2009 collision: real speed, no broken numbers, pieces only ever go down in number', () => {
  expect(crash.kms).toBeCloseTo(11.6, 1); // widely reported as 11.7 km/s
  expect(sim.whole).toBe(true);
  for (const k of ['a', 'e', 'raan', 'argp', 'density', 'm0', 'n0'] as const) expect(sim[k].every(Number.isFinite), k).toBe(true);
  const left = (t: number) => sim.end.filter((x) => x > t).length;
  expect(left(YEAR)).toBeLessThan(sim.n); expect(left(18 * YEAR)).toBeLessThan(left(YEAR)); expect(left(50 * YEAR)).toBeLessThan(left(18 * YEAR));
});

const sat = (id: number, name: string, meanMotion: number, more: Partial<SpaceObject> = {}) => ({ id, name, intl: '', epoch: '2026-12-27T00:00:00', meanMotion, ecc: 0.001, inc: 86, raan: 0, argp: 0, ma: 0, bstar: 0, ndot: 0, nddot: 0, type: 'PAY', owner: 'US', launch: '', ops: '+', ...more }) as SpaceObject;

test('satellites inside the cloud are at risk, dead ones and high ones are left out', () => {
  const list = atRisk(sim, [sat(1, 'IRIDIUM 100', 14.34), sat(2, 'IRIDIUM 101', 14.34), sat(3, 'GPS', 2), sat(4, 'IRIDIUM 9', 14.34, { ops: '-' }), sat(5, 'ISS (ZARYA)', 15.5)]);
  expect(list[0]).toMatchObject({ fleet: 'IRIDIUM', satellites: 2 });
  expect(list.map((r) => r.fleet)).not.toContain('GPS');
  // Twice the pieces, twice the passes
  expect(atRisk({ density: sim.density.map((d) => d * 2) }, [sat(1, 'IRIDIUM 100', 14.34)])[0].passes).toBeCloseTo(list[0].passes, 6);
  expect(sim.density).toHaveLength(TIMES.length * SHELLS);
});

test('shared links survive a round trip, and bad ones are pulled into range', () => {
  const hubble = sat(20580, 'HST', 15.1), find = (id: number) => (id === 20580 ? hubble : id === 25544 ? sat(25544, 'ISS (ZARYA)', 15.5) : undefined), s = { id: 20580, kg: 11110, hitKg: 1.5, kms: 12.3, seed: 42 };
  expect(readSetup(link(s).slice(5).split('/'), find)).toEqual(s);
  expect(readSetup(['20580', '-5', '9e99', 'x', '1.7'], find)).toEqual({ id: 20580, kg: 1, hitKg: 5000, kms: 10, seed: 1 });
  expect(readSetup(['25544', '1', '1', '1', '1'], find).id).toBe(REAL); // people live there
  expect(readSetup([''], find).id).toBe(REAL);
  expect(canCrash(sat(9, 'GPS', 2))).toBe(false);
});

test('the film clock never runs backward and can be looked up both ways', () => {
  expect(markAt(0)).toBeCloseTo(FIRST, 6); expect(markAt(LENGTH)).toBe(LAST);
  let was = -Infinity; for (let T = 0; T <= LENGTH; T += 0.05) { const s = markAt(T); expect(s).toBeGreaterThanOrEqual(was); was = s; }
  for (const s of [-5, 0, 3, 12, 25]) expect(markAt(filmAt(s))).toBeCloseTo(s, 5);
});

test('real debris is counted by launch, type and decay date', () => {
  const csv = 'OBJECT_NAME,OBJECT_ID,OBJECT_TYPE,DECAY_DATE\nA,1997-051C,PAY,\nB,1997-051D,DEB,2010-06-01\nC,1997-051E,DEB,\nD,1993-036F,DEB,2009-12-31\nE,2000-001A,DEB,';
  expect(debris2009(csv, 2011)).toEqual({ from: 2010, iridium: { total: 2, left: [2, 1] }, cosmos: { total: 1, left: [0, 0] } });
});
