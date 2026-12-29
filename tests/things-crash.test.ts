import { expect, test } from 'vitest';
import { begin, energy, meet, planet, settle, step, type Cloud } from '../shared/big/crash.ts';
import { forces } from '../shared/big/forces.ts';
import { G, IRON, MATTER, ROCK, coldDensity, coldEnergy, inside, kelvin, squeeze } from '../shared/big/matter.ts';

const EARTH = 5.972e24, MOON = 7.342e22, pc = new Float64Array(2);
const press = (kind: number, rho: number, u: number) => { squeeze(kind, rho, u, pc); return pc[0]; };
const length = (a: ArrayLike<number>, i: number) => Math.hypot(a[3 * i], a[3 * i + 1], a[3 * i + 2]);
const sum = (c: Cloud, f: (i: number) => number) => { let s = 0; for (let i = 0; i < c.n; i++) s += f(i); return s; };
const drift = (c: Cloud) => Math.hypot(...[0, 1, 2].map((d) => sum(c, (i) => c.v[3 * i + d]))) / sum(c, (i) => length(c.v, i));
const total = (c: Cloud) => { const e = energy(c); return e.motion + e.heat + e.pull; };

test('rock and iron push back with no jumps, and sound runs at the speed their pressure implies', () => {
  for (const kind of [ROCK, IRON]) {
    const { rho, boils, gone } = MATTER[kind]; expect(press(kind, rho, 0)).toBe(0); expect(coldEnergy(kind, rho)).toBe(0);
    for (const u of [boils, gone]) for (const n of [0.5, 0.8, 0.95]) expect(Math.abs(press(kind, n * rho, u * 1.000001) - press(kind, n * rho, u * 0.999999))).toBeLessThan(1e6);
    for (const [n, u] of [[1.4, 5e6], [2, 9e6], [0.8, 1e7], [0.5, 2e7], [0.9, gone * 0.9]]) {
      const h = 1e-5, r = n * rho, p = press(kind, r, u), c = pc[1], byRho = (press(kind, r * (1 + h), u) - press(kind, r * (1 - h), u)) / (2 * h * r), byU = (press(kind, r, u * (1 + h)) - press(kind, r, u * (1 - h))) / (2 * h * u);
      expect(p).toBeGreaterThan(1e9); expect(c / Math.sqrt(byRho + (p / r ** 2) * byU)).toBeCloseTo(1, 4);
    }
    for (const p of [1e9, 5e10, 3e11]) { const r = coldDensity(kind, p); expect(press(kind, r, coldEnergy(kind, r)) / p).toBeCloseTo(1, 2); expect(kelvin(kind, r, coldEnergy(kind, r))).toBe(300); }
  }
});

test('the pull from the tree is within 1% of adding up every pair', () => {
  // Two planets about to touch, 3,000 particles. Pressure switched off, so only gravity is left.
  const c = meet(planet(EARTH, 0.3, 2700), planet(EARTH / 9, 0.3, 300), 9300, 0.7, 1), f = begin(c), H = c.reach, all = new Float64Array(3 * c.n);
  f.is.fill(0); f.is.forEach((_, k) => { if (k % 4 === 2) f.is[k] = 1; }); f.out.fill(0); f.pull(0, c.n); f.press();
  for (let i = 0; i < c.n; i++) for (let j = 0; j < i; j++) {
    const d = [0, 1, 2].map((k) => c.at[3 * j + k] - c.at[3 * i + k]), r = Math.hypot(...d), q = r / H;
    const s = G * c.kg * (q >= 1 ? 1 / r ** 3 : (14 - 84 * q ** 2 + 140 * q ** 3 - 90 * q ** 4 + 21 * q ** 5) / H ** 3); // the share of a Wendland C2 ball inside r
    for (let k = 0; k < 3; k++) { all[3 * i + k] += d[k] * s; all[3 * j + k] -= d[k] * s; }
  }
  const mean = sum(c, (i) => length(all, i)) / c.n, off = Array.from({ length: c.n }, (_, i) => { const o = f.order[i]; return Math.hypot(...[0, 1, 2].map((k) => f.out[8 * i + k] - all[3 * o + k])) / mean; }).sort((a, b) => a - b);
  const net = Math.hypot(...[0, 1, 2].map((k) => { let s = 0; for (let i = 0; i < c.n; i++) s += f.out[8 * i + k]; return s; })) / (mean * c.n);
  console.log(`the tree's own leftover push, which each step takes out: ${net.toExponential(1)} of all pulls`);
  console.log(`tree against every pair, as a share of the mean pull: middle ${(100 * off[c.n >> 1]).toFixed(3)}%, worst ${(100 * off[c.n - 1]).toFixed(3)}%`);
  expect(off[c.n - 1]).toBeLessThan(0.01);
});

test('shares worked out apart add up to the same as one worker doing it all', () => {
  const c = meet(planet(EARTH, 0.3, 900), planet(EARTH / 9, 0.3, 100), 9300, 0.7, 1), one = begin(c), cuts = [0, 211.4, 640, 1000], add = (a: Float64Array, b: Float64Array) => b.forEach((x, i) => (a[i] += x));
  const team = cuts.slice(1).map(() => forces(c.n, c.kg, c.reach)), rho = new Float64Array(c.n), out = new Float64Array(8 * c.n);
  team.forEach((f, k) => { f.sort(c.at, c.vNext); f.crowd(cuts[k], cuts[k + 1]); add(rho, f.rho); }); expect(team.reduce((s, f) => s + f.pairs(), 0)).toBe(one.pairs());
  team[0].rho.set(rho); team[0].state(c.uNext, c.iron, new Float64Array(c.n).fill(1));
  team.forEach((f, k) => { f.is.set(team[0].is); f.out.fill(0); f.pull(cuts[k], cuts[k + 1]); f.press(); add(out, f.out); });
  let worst = 0; for (let k = 0; k < 8; k++) { let big = 0; for (let i = k; i < out.length; i += 8) big = Math.max(big, Math.abs(one.out[i])); for (let i = k; i < out.length; i += 8) worst = Math.max(worst, Math.abs(out[i] - one.out[i]) / big); }
  expect(worst).toBeLessThan(1e-9);
});

test('a resting Earth stays round and still, with about the right pressure and density in the middle', () => {
  const c = settle(planet(EARTH, 0.325, 2000), 200), f = begin(c), size = () => Math.sqrt(sum(c, (i) => length(c.at, i) ** 2) / c.n), before = size(), start = total(c);
  while (c.t < 6 * 3600) step(c, f);
  const spread = [0, 1, 2].map((k) => Math.sqrt(sum(c, (i) => c.at[3 * i + k] ** 2))), speed = Math.sqrt(sum(c, (i) => length(c.v, i) ** 2) / c.n);
  const middle = Array.from({ length: c.n }, (_, i) => i).sort((a, b) => length(c.at, a) - length(c.at, b)).slice(0, 20), rho = middle.reduce((s, i) => s + c.rho[i], 0) / 20, gpa = middle.reduce((s, i) => s + press(c.iron[i], c.rho[i], c.u[i]), 0) / 20 / 1e9;
  const top = Math.max(...Array.from({ length: c.n }, (_, i) => length(c.at, i))) + Math.cbrt(c.kg / 3500) / 2, thin = inside(EARTH, 0.325);
  console.log(`Earth after 6 h: ${speed.toFixed(0)} m/s, radius ${(top / 1000).toFixed(0)} km (real 6371), middle ${gpa.toFixed(0)} GPa (real 364) and ${rho.toFixed(0)} kg/m3 (real 13088). Without particles: ${(thin.r[499] / 1000).toFixed(0)} km, ${(thin.p[0] / 1e9).toFixed(0)} GPa, ${thin.rho[0].toFixed(0)} kg/m3`);
  expect(Math.max(...spread) / Math.min(...spread)).toBeLessThan(1.02); expect(size() / before).toBeCloseTo(1, 2); expect(speed).toBeLessThan(112); // 1% of the speed it takes to leave
  expect(Math.abs(total(c) / start - 1)).toBeLessThan(0.001);
  // Real values: Preliminary Reference Earth Model, Dziewonski and Anderson 1981.
  expect(top / 6.371e6).toBeCloseTo(1, 1); expect(Math.abs(gpa / 364 - 1)).toBeLessThan(0.25); expect(Math.abs(rho / 13088 - 1)).toBeLessThan(0.25);
}, 60000);

test('a crash keeps its momentum to 1 part in 10,000 and its energy to 1%', () => {
  const c = meet(settle(planet(EARTH * 0.89, 0.3, 712), 150), settle(planet(EARTH * 0.11, 0.3, 88), 150), 9300, 0.71), f = begin(c), start = energy(c), before = total(c), spin = () => sum(c, (i) => c.at[3 * i] * c.v[3 * i + 1] - c.at[3 * i + 1] * c.v[3 * i]), turn = spin();
  let worst = 0, push = 0, hot = 0; const p0 = sum(c, (i) => length(c.v, i));
  while (c.t < 12 * 3600) { step(c, f); push = Math.max(push, drift(c) * (sum(c, (i) => length(c.v, i)) / p0)); if (c.t < 4 * 3600) worst = Math.max(worst, Math.abs(total(c) - before)); }
  worst = Math.max(worst, Math.abs(total(c) - before)); for (let i = 0; i < c.n; i++) hot += kelvin(c.iron[i], c.rho[i], c.u[i]) / c.n;
  console.log(`crash of 800 particles, 12 h: momentum off by ${push.toExponential(1)}, energy by ${((100 * worst) / start.motion).toFixed(2)}% of the energy of motion, spin by ${(100 * (spin() / turn - 1)).toFixed(2)}%, mean warmth ${hot.toFixed(0)} K`);
  expect(push).toBeLessThan(1e-4); expect(worst / start.motion).toBeLessThan(0.01); expect(Math.abs(spin() / turn - 1)).toBeLessThan(0.01); expect(hot).toBeGreaterThan(1500);
}, 60000);

/** Middle place or speed along one axis, of the first k particles or of the rest. */
const middle = (c: Cloud, a: Float64Array, d: number, k: number, rest: boolean) => { let s = 0; const from = rest ? k : 0, to = rest ? c.n : k; for (let i = from; i < to; i++) s += a[3 * i + d]; return s / (to - from); };
const between = (c: Cloud, a: Float64Array, d: number, k: number) => middle(c, a, d, k, true) - middle(c, a, d, k, false);

test('two small bodies let go far apart meet head on, at the speed gravity gives them', () => {
  const k = 400, one = () => settle(planet(MOON, 0.02, k), 150), c = meet(one(), one(), 1, 0, 1), gap = 2.2e7, near = between(c, c.at, 0, k);
  c.v.fill(0); for (let i = 0; i < c.n; i++) c.at[3 * i] += ((i < k ? -1 : 1) * Math.sign(near) * (gap - Math.abs(near))) / 2;
  // They feel each other as soon as their outermost particles are one reach apart.
  const f = begin(c), touch = 2 * 1.737e6 + c.reach; while (Math.abs(between(c, c.at, 0, k)) > touch) step(c, f);
  const speed = Math.abs(between(c, c.v, 0, k)), should = Math.sqrt(2 * G * c.n * c.kg * (1 / Math.abs(between(c, c.at, 0, k)) - 1 / gap)), side = Math.hypot(between(c, c.at, 1, k), between(c, c.at, 2, k));
  console.log(`two Moons meet at ${speed.toFixed(0)} m/s, gravity says ${should.toFixed(0)}, ${(side / 1000).toFixed(1)} km off line`);
  expect(Math.abs(speed / should - 1)).toBeLessThan(0.01); expect(side).toBeLessThan(0.01 * touch);
  // Head on and equally heavy: they end up as one body, standing still. Its two halves can't be further apart than its radius.
  const until = c.t + 4 * 3600; while (c.t < until) step(c, f);
  expect(Math.abs(between(c, c.at, 0, k))).toBeLessThan(1.737e6 * Math.cbrt(2)); expect(Math.sqrt(sum(c, (i) => length(c.v, i) ** 2) / c.n)).toBeLessThan(0.25 * should);
}, 60000);

test('a throw arrives at the speed and offset it was given', () => {
  const pair = (apart: number) => meet(planet(EARTH * 0.89, 0.3, 712), planet(EARTH * 0.11, 0.3, 88), 9300, 0.71, apart), c = pair(2.5), near = pair(1), touch = Math.hypot(between(near, near.at, 0, 712), between(near, near.at, 1, 712)), gm = G * c.n * c.kg;
  let x = between(c, c.at, 0, 712), y = between(c, c.at, 1, 712), vx = between(c, c.v, 0, 712), vy = between(c, c.v, 1, 712); expect(Math.hypot(x, y) / touch).toBeCloseTo(2.5, 1);
  while (Math.hypot(x, y) > touch) { const s = gm / Math.hypot(x, y) ** 3; vx -= x * s; vy -= y * s; x += vx; y += vy; } // two points, falling towards each other
  expect(Math.hypot(vx, vy) / 9300).toBeCloseTo(1, 2); expect(Math.abs(x * vy - y * vx) / Math.hypot(vx, vy) / touch).toBeCloseTo(0.71, 2);
});

test('a throw slower than gravity alone would make it starts from as far out as such a path goes, never inside the planet', () => {
  const near = (c: Cloud) => Math.hypot(...[0, 1, 2].map((d) => between(c, c.at, d, 712))), pair = (speed: number, offset: number, apart = 2.5) => meet(planet(EARTH * 0.89, 0.3, 712), planet(EARTH * 0.11, 0.3, 88), speed, offset, apart), touch = near(pair(9300, 0.5, 1));
  for (const [speed, offset] of [[5000, 0.5], [2000, 0.3], [2000, 0], [7000, 1]]) { const c = pair(speed, offset); expect(c.v.every(Number.isFinite)).toBe(true); expect(near(c) / touch, `${speed} m/s`).toBeGreaterThan(0.99); expect(near(c) / touch).toBeLessThan(2.5); }
});
