import { gstime, propagate } from 'satellite.js';
import { expect, test } from 'vitest';
import { altitudes, hermite, look, passes, regime, skyBasis, skyPoint, stateAt, sunKm, toRecord } from '../shared/orbit.ts';
import type { SpaceObject } from '../shared/types.ts';

// Object 00005 from the published SGP4 verification set (Vallado et al., "Revisiting Spacetrack Report #3").
const vanguard: SpaceObject = { id: 5, name: 'VANGUARD 1', intl: '1958-002B', epoch: '2000-06-27T18:50:19.733568', meanMotion: 10.82419157, ecc: 0.1859667, inc: 34.2682, raan: 348.7242, argp: 331.7664, ma: 19.3264, bstar: 0.000028098, ndot: 0.00000023, nddot: 0, type: 'PAY', owner: 'US', launch: '1958-03-17', ops: '' };
const iss: SpaceObject = { ...vanguard, id: 25544, name: 'ISS', epoch: '2026-12-27T00:00:00', meanMotion: 15.49, ecc: 0.0005, inc: 51.64, raan: 100, argp: 80, ma: 10, bstar: 0.0002, ndot: 0.0001 };
const T0 = Date.parse('2026-12-27T00:00:00Z');

test('matches the published SGP4 reference positions', () => {
  const rec = toRecord(vanguard), epoch = Date.parse('2000-06-27T18:50:19.733Z') + 0.568;
  const p = propagate(rec, new Date(epoch))!.position, q = propagate(rec, new Date(epoch + 360 * 60e3))!.position;
  // Dates carry whole milliseconds, worth up to about 8 m of travel here.
  for (const [got, want] of [[p.x, 7022.46529266], [p.y, -1400.08296755], [p.z, 0.03995155], [q.x, -7154.03120202], [q.y, -3783.17682504], [q.z, -3536.19412294]]) expect(Math.abs(got - want)).toBeLessThan(0.01);
});

test('IDs above 5 digits give the same orbit', () => {
  expect(toRecord({ ...iss, id: 101787 }).error).toBe(0);
  expect(stateAt(toRecord({ ...iss, id: 101787 }), T0)!.alt).toBeCloseTo(stateAt(toRecord(iss), T0)!.alt, 9);
});

test('sorts orbits into regimes', () => {
  expect(regime(15.49, 0.0005)).toBe('LEO');
  expect(regime(2.0056, 0.01)).toBe('MEO');
  expect(regime(1.0027, 0.0002)).toBe('GEO');
  expect(regime(2.006, 0.72)).toBe('HEO');
  expect(altitudes(1.0027, 0).apogee).toBeCloseTo(35786, -1);
});

test('the drawn curve stays within 100 m of SGP4 across a 4-minute gap', () => {
  const rec = toRecord(iss), at = (s: number) => propagate(rec, new Date(T0 + s * 1000))!, a = at(0), b = at(240), arr = (v: { x: number; y: number; z: number }) => [v.x, v.y, v.z];
  for (const s of [30, 120, 200]) {
    const want = arr(at(s).position), got = [0, 1, 2].map((i) => hermite(arr(a.position), arr(a.velocity), arr(b.position), arr(b.velocity), i, s / 240, 240));
    expect(Math.hypot(...got.map((g, i) => g - want[i]))).toBeLessThan(0.1);
  }
});

test('passes agree with checking every second', () => {
  const rec = toRecord(iss), at = { lat: 28.6, lon: 77.2 }, found = passes(rec, at, T0, 24, 10);
  let above = 0;
  for (let t = T0; t < T0 + 86400e3; t += 1000) if (look(propagate(rec, new Date(t))!.position, gstime(new Date(t)), at).el >= 10) above++;
  expect(found.length).toBeGreaterThan(2);
  expect(Math.abs(found.reduce((s, p) => s + p.set - p.rise, 0) / 1000 - above)).toBeLessThan(found.length * 2);
  for (const p of found) { expect(p.maxEl).toBeGreaterThanOrEqual(10); expect(p.rise).toBeLessThanOrEqual(p.peak); expect(p.peak).toBeLessThanOrEqual(p.set); }
});

test('an object that never sets is one long pass', () => {
  const geo = { ...iss, meanMotion: 1.00273, ecc: 0.0001, inc: 0.02, bstar: 0, ndot: 0 }, rec = toRecord(geo), s = stateAt(rec, T0)!;
  const found = passes(rec, { lat: 0, lon: s.lon }, T0, 24, 10);
  expect(found).toHaveLength(1);
  expect(found[0].set - found[0].rise).toBe(86400e3);
  expect(found[0].maxEl).toBeGreaterThan(85);
});

test('works at the pole, and the winter sun is below its horizon', () => {
  expect(look(sunKm(T0), gstime(new Date(T0)), { lat: 90, lon: 0 }).el).toBeCloseTo(-23.3, 0);
});

test('the fast sky maths matches the library', () => {
  const p = stateAt(toRecord(iss), T0)!.p, g = gstime(new Date(T0));
  for (const at of [{ lat: 28.6, lon: 77.2 }, { lat: -45, lon: -170 }, { lat: 89.9, lon: 5 }]) {
    const a = look(p, g, at), b = skyPoint([p.x, p.y, p.z], skyBasis(at, g));
    expect(b.el).toBeCloseTo(a.el, 6); expect(b.az).toBeCloseTo(a.az, 6);
  }
});
