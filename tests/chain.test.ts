import { expect, test } from 'vitest';
import { buildLeo } from '../job/leo.ts';
import { chain, hitOdds, type Plan } from '../shared/chain.ts';
import { kgOf, readLeo, type Leo } from '../shared/leo.ts';

const quiet: Plan = { years: 1, launches: false, dodge: 0, tidy: 0, remove: 0, strikes: 0, silent: true, first: 0 };
/** n equal objects on circular orbits spread evenly from 700 to 900 km, all tilted the same. */
const shell = (n: number, size: number, tilt: number, works = 0): Leo => { const f = (v: (i: number) => number) => Float32Array.from({ length: n }, (_, i) => v(i)), h = (i: number) => 700 + (200 * (i + 0.5)) / n; return { n, at: Date.parse('2026-12-27'), names: ['X'], id: Uint32Array.from({ length: n }, (_, i) => i + 1), name: new Uint32Array(n), low: f(h), high: f(h), tilt: f(() => tilt), type: new Uint8Array(n), works: new Uint8Array(n).fill(works), kg: f(() => 1000), size: f(() => size), am: f(() => 1e-5) }; };

test('hits happen as often as the kinetic theory says they should', () => {
  // Worked out a second way: how crowded each latitude is, and how fast northbound and southbound traffic cross there.
  const N = 12000, D = 10, I = 1.2, v = 7.45; let sum = 0; const K = 20000;
  for (let h = 0; h < 8; h++) { const R = 6378.137 + 712.5 + h * 25, share = N / 8; for (let k = 0; k < K; k++) { const u = ((k + 0.5) / K) * (Math.PI / 2), s = Math.sin(I) * Math.sin(u), cosLat = Math.sqrt(1 - s * s), n = share / (2 * Math.PI ** 2 * R * R * 25 * Math.sqrt(Math.sin(I) ** 2 - s * s)), east = Math.cos(I) / cosLat; sum += 0.5 * share * n * 0.5 * 2 * v * Math.sqrt(Math.max(0, 1 - east * east)) / K; } }
  const expected = sum * Math.PI * (D / 1000) ** 2 * 365.25 * 86400; let hits = 0; const runs = 4;
  for (let s = 1; s <= runs; s++) hits += chain(shell(N, D, I), quiet, s).crashes.filter((c) => c.a < N && c.b < N).length;
  expect(expected * runs).toBeGreaterThan(60); expect(Math.abs(hits - expected * runs)).toBeLessThan(3.5 * Math.sqrt(expected * runs) + 0.06 * expected * runs);
}, 60000);

test('one seed always gives the same future, another gives a different one', () => {
  const run = (seed: number) => chain(shell(9000, 10, 1.4), quiet, seed), a = run(1), b = run(1), c = run(2);
  expect(b.crashes).toEqual(a.crashes); expect(b.record.gone).toEqual(a.record.gone); expect(c.crashes).not.toEqual(a.crashes);
});

test('satellites that always steer clear never crash, and replaced fleets stay the same size', () => {
  const r = chain(shell(3000, 10, 1.4, 1), { ...quiet, years: 12, silent: false, launches: true, dodge: 1, tidy: 1 }, 1);
  expect(r.crashes).toHaveLength(0); expect(r.record.n).toBe(3000); expect(r.counts[0][12]).toBeCloseTo(3000, 0);
});

test('strikes break what they hit, and the pieces are on record with their crash', () => {
  const r = chain(shell(400, 3, 1.4, 1), { ...quiet, years: 2, silent: false, strikes: 5 }, 3), hit = r.crashes.filter((c) => c.b < 0);
  expect(hit).toHaveLength(5); for (const c of hit) { expect(c.day).toBeLessThanOrEqual(40); expect(c.whole).toBe(true); expect(c.pieces).toBeGreaterThan(200); expect(r.record.gone[c.a]).toBe(Math.fround(c.day)); }
  let pieces = 0; for (let i = 0; i < r.record.n; i++) if (r.record.crash[i] >= 0) { pieces += r.record.weight[i]; expect(r.record.type[i]).toBe(3); expect(r.record.born[i]).toBe(Math.fround(r.crashes[r.record.crash[i]].day)); }
  const made = hit.reduce((n, c) => n + c.pieces, 0); expect(pieces).toBeLessThanOrEqual(made * 1.02); expect(pieces).toBeGreaterThan(made * 0.6); // the rest fall at once
});

test('the first object can be named, and cleaning up removes the heaviest dead objects', () => {
  expect(chain(shell(50, 3, 1), { ...quiet, first: 7 }, 1).crashes[0]).toMatchObject({ day: 0, a: 6, b: -1 });
  const s = shell(100, 3, 1); s.kg[50] = 9000; const r = chain(s, { ...quiet, years: 3, remove: 1 }, 1);
  expect(Array.from(r.record.gone.subarray(0, 100)).filter((d) => d < Infinity)).toHaveLength(3); expect(r.record.gone[50]).toBeLessThan(500);
});

test('reads SATCAT: low orbit only, still up on the day, with a mass for each', () => {
  const csv = `OBJECT_NAME,OBJECT_ID,NORAD_CAT_ID,OBJECT_TYPE,OPS_STATUS_CODE,LAUNCH_DATE,DECAY_DATE,INCLINATION,APOGEE,PERIGEE,RCS,ORBIT_CENTER
SL-16 R/B,1985-097B,16182,R/B,,1985-10-22,,71.0,844,831,8.2,EA
STARLINK-1008,2019-074B,44714,PAY,+,2019-11-11,,53.0,551,549,,EA
ISS (ZARYA),1998-067A,25544,PAY,+,1998-11-20,,51.6,422,414,,EA
GEO SAT,2001-001A,26000,PAY,+,2001-01-01,,0.1,35800,35780,,EA
FELL,1990-001A,20000,PAY,D,1990-01-01,1999-01-01,60,300,200,1,EA
FELL LATER,1990-002A,20001,DEB,,1990-01-01,2020-01-01,60,700,600,0.02,EA`;
  const now = buildLeo(csv, '2026-12-27'), then = buildLeo(csv, '2005-01-01'); expect(now.rows.map((r) => r[0])).toEqual([16182, 44714, 25544]); expect(then.rows.map((r) => r[0])).toEqual([16182, 25544, 20001]); // the station is in the list, but never in a run
  const o = readLeo(now); expect(o.n).toBe(2); expect([...o.kg]).toEqual([9000, 575]); expect([...o.works]).toEqual([0, 1]); expect(o.type[0]).toBe(1);
  expect(kgOf('UNKNOWN', 'PAY')).toBe(500); expect(kgOf('UNKNOWN R/B', 'R/B')).toBe(2000);
  expect(hitOdds(0, 5)).toBe(0); expect(hitOdds(1e-7, 5)).toBeCloseTo(0.00158, 4);
});
