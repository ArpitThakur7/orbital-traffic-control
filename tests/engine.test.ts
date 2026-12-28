import { expect, test } from 'vitest';
import { dice, orbitOf, placeOf } from '../shared/breakup.ts';
import { MU, follow } from '../shared/decay.ts';
import { AWAY, NEW, OLD, SAT, World, drift, moonKm, type Item } from '../shared/engine.ts';
import { EARTH_KM } from '../shared/orbit.ts';

const T0 = Date.parse('2026-12-27T12:00:00Z'), RAD = Math.PI / 180, DAY = 86400;
const item = (o: Partial<Parameters<typeof placeOf>[0]>, x: Partial<Item> = {}): Item => ({ name: 'X', type: SAT, kg: 500, size: 3, am: 0, s: placeOf({ a: 7000, e: 0.001, i: 1, raan: 0, argp: 0, m: 0, ...o }), ...x });
const orbit = (w: World, i = 0) => orbitOf(w.state(i))!;

test('the main pull alone follows Kepler exactly, on any path, forwards and back', () => {
  for (const e of [0, 0.3, 0.74]) {
    const o = { a: 26000, e, i: 1, raan: 2, argp: 0.5, m: 0.2 }, s = placeOf(o), p = Float64Array.from(s.slice(0, 3)), v = Float64Array.from(s.slice(3)), dt = 5000;
    drift(p, v, 0, dt, MU); const want = placeOf({ ...o, m: o.m + Math.sqrt(MU / o.a ** 3) * dt });
    for (let c = 0; c < 3; c++) { expect(p[c]).toBeCloseTo(want[c], 5); expect(v[c]).toBeCloseTo(want[c + 3], 8); }
    drift(p, v, 0, -dt, MU); for (let c = 0; c < 3; c++) expect(p[c]).toBeCloseTo(s[c], 5);
  }
  // Fast enough to escape: energy has to stay the same, and small steps have to agree with one big one.
  const go = (steps: number) => { const p = Float64Array.from([7000, 0, 0]), v = Float64Array.from([2, 12, 1]); for (let k = 0; k < steps; k++) drift(p, v, 0, 20000 / steps, MU); return [...p, ...v]; }, one = go(1), many = go(200), energy = (s: number[]) => Math.hypot(s[3], s[4], s[5]) ** 2 / 2 - MU / Math.hypot(s[0], s[1], s[2]);
  expect(energy(one)).toBeCloseTo(149 / 2 - MU / 7000, 8); for (let c = 0; c < 6; c++) expect(one[c]).toBeCloseTo(many[c], 4);
});

test('with gravity off, everything flies straight on', () => {
  const w = new World(1, T0); w.laws = { gravity: 0, air: 0, big: 1 }; const a = item({}); w.add(a); w.advance(600); const s = w.state(0);
  for (let c = 0; c < 3; c++) expect(s[c]).toBeCloseTo(a.s[c] + a.s[c + 3] * 600, 1);
});

test('the bulge turns a sun-synchronous orbit by just under a degree a day, and energy does not leak', () => {
  const w = new World(1, T0); w.laws.air = 0; w.add(item({ a: EARTH_KM + 800, e: 0.0011, i: 98.6 * RAD })); const from = orbit(w); w.advance(10 * DAY); const to = orbit(w);
  expect((to.raan - from.raan) / RAD / 10).toBeCloseTo(0.9856, 1); expect(Math.abs(to.a - from.a)).toBeLessThan(20); expect(to.i / RAD).toBeCloseTo(98.6, 1);
  // Same place on the orbit after many laps, so the bulge's own ripple in size drops out.
  const high = new World(1, T0); high.laws.air = 0; high.add(item({ a: 7200, i: 0.5 })); const mean = () => { let s = 0; for (let k = 0; k < 101; k++) { high.advance(60.2); s += orbit(high).a; } return s / 101; }, start = mean(); high.advance(20 * DAY); expect(Math.abs(mean() - start)).toBeLessThan(0.05);
});

test('the Moon is where the almanac says, and with the Sun it tilts a geostationary orbit by most of a degree a year', () => {
  const m = moonKm(Date.parse('1994-04-28T00:00:00Z')); // Vallado, example 5-3
  expect(Math.hypot(m.x + 134240.6, m.y + 311571.6, m.z + 126693.8)).toBeLessThan(400);
  const w = new World(1, T0); w.add(item({ a: 42164.2, e: 0.0001, i: 1e-4 }, { am: 0.01 })); w.advance(365 * DAY, false); const tilt = orbit(w).i / RAD; expect(tilt).toBeGreaterThan(0.65); expect(tilt).toBeLessThan(1);
}, 30000);

test('air brings a low object down when the decay model says it should, and never without air', () => {
  // The bulge makes the height ripple by a few km each lap, and the decay model wants the average.
  const am = 0.02, o = { a: EARTH_KM + 260, e: 0.0005, i: 0.9, raan: 0, argp: 0, m: 0 }, lap = new World(1, T0); lap.laws.air = 0; lap.add(item(o)); let mean = 0; for (let k = 0; k < 540; k++) { lap.advance(10); mean += Math.hypot(...lap.state(0).slice(0, 3)) / 540; }
  const times = Float64Array.from({ length: 200 }, (_, k) => k * 0.25 * DAY), end = follow({ ...o, a: mean, am }, times, 2026.99).end / DAY;
  const w = new World(1, T0); w.add(item(o, { am })); let days = 0; while (w.up[0] && days < 60) { w.advance(DAY / 24, false); days += 1 / 24; }
  expect(w.burned).toBe(1); expect(w.happened[0].kind).toBe('burn'); expect(days / end).toBeGreaterThan(0.85); expect(days / end).toBeLessThan(1.15);
  const free = new World(1, T0); free.laws.air = 0; free.add(item(o, { am })); free.advance(days * 1.5 * DAY, false); expect(free.up[0]).toBe(1);
});

test('finds the same close passes as checking every pair, second by second', () => {
  const d = dice(4), n = 2000, make = () => { const w = new World(n, T0); return w; }, a = make(), b = make();
  for (let i = 0; i < n; i++) { const o = item({ a: EARTH_KM + 700 + 2 * d.next(), e: 0, i: 0.3 + 1.5 * d.next(), raan: 6.28 * d.next(), m: 6.28 * d.next() }, { size: 0.001 }); a.add(o); b.add(o); }
  let found = 0; const near = new Set<number>(), dt = 10, T = 3600;
  for (let t = 0; t < T; t += dt) {
    b.advance(dt, false);
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) {
      const x = b.pos[i * 3] - b.pos[j * 3], y = b.pos[i * 3 + 1] - b.pos[j * 3 + 1], z = b.pos[i * 3 + 2] - b.pos[j * 3 + 2]; if (x * x + y * y + z * z > 90 ** 2) continue;
      const u = b.vel[i * 3] - b.vel[j * 3], v = b.vel[i * 3 + 1] - b.vel[j * 3 + 1], q = b.vel[i * 3 + 2] - b.vel[j * 3 + 2], v2 = u * u + v * v + q * q, s = -(x * u + y * v + z * q) / v2; if (v2 < 1e-4 || s < -dt / 2 || s >= dt / 2) continue;
      if (Math.hypot(x + u * s, y + v * s, z + q * s) < 1) { found++; near.add(i * n + j); }
    }
  }
  // This check looks from 5 s after the start to 5 s after the end. The engine looks from start to end, so let one or two differ.
  a.advance(T); expect(found).toBeGreaterThan(8); expect(Math.abs(a.passes - found)).toBeLessThanOrEqual(2);
}, 60000);

test('two objects that meet break up by themselves at real size, and no mass is made', () => {
  const w = new World(9000, T0), at = placeOf({ a: 7150, e: 0, i: 1.5, raan: 0, argp: 0, m: 1 }), other = [at[0], at[1], at[2], -at[3], -at[4], -at[5]], back = (s: number[]) => { const o = new World(1, T0 + 200e3); o.add(item({}, { s, am: 0.005 })); o.advance(-200, false); return o.state(0); };
  w.add(item({}, { s: back(at), kg: 900, name: 'A' })); w.add(item({}, { s: back(other), kg: 500, name: 'B' }));
  w.advance(170); expect(w.crashes).toBe(0); w.advance(60); expect(w.crashes).toBe(1);
  const [h] = w.happened; expect(Math.abs((h.t - T0) / 1000 - 200)).toBeLessThan(1); expect(h.kms).toBeCloseTo(2 * Math.sqrt(MU / 7150), 1); expect(h.chained).toBe(false); expect(w.up[0] + w.up[1]).toBe(0);
  let kg = 0, n = 0; for (let i = 0; i < w.n; i++) if (w.up[i]) { kg += w.kg[i]; n++; expect(w.type[i]).toBe(NEW); } expect(n).toBeGreaterThan(200); expect(kg).toBeLessThanOrEqual(1401); expect(kg).toBeGreaterThan(200);
});

test('a thrown object finds its target at any speed the world is run at', () => {
  for (const pace of [1, 45, 360]) { const w = new World(9000, T0); w.add(item({ a: 7000, i: 0.9 })); w.throwAt(0, { name: 'stage', type: 1, kg: 9000, size: 8, am: 0.005 }, 9, 600); for (let t = 0; t < 660; t += pace) w.advance(pace); expect(w.crashes).toBe(1); expect(w.happened[0].kms).toBeCloseTo(9, 0); }
});

test('places in the list are used again only after a pause, and a full list keeps working', () => {
  const w = new World(60, T0); w.add(item({})); w.add(item({ m: 1 })); w.blast(0); expect(w.up[0]).toBe(0); expect(w.left).toBeGreaterThanOrEqual(0); expect(w.add(item({ m: 2 }))).not.toBe(0);
  for (let k = 0; k < 4; k++) w.tick(); const slots = new Set<number>(); for (let k = 0; k < 60; k++) { const i = w.add(item({ m: k / 10 }, { type: OLD })); if (i >= 0) { expect(slots.has(i)).toBe(false); slots.add(i); } } expect(slots.has(0)).toBe(true); expect(w.add(item({}))).toBe(-1);
  const out = new World(1, T0); out.add(item({}, { s: [AWAY + 1, 0, 0, 1, 0, 0] })); out.advance(1); expect(out.gone).toBe(1);
});
