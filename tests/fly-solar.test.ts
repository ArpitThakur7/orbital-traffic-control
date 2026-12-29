import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parsePull, parseVectors, type Check, type Solar } from '../job/solar.ts';
import type { V3 } from '../shared/sim.ts';

const read = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8')), solar: Solar = read('../public/worlds/solar.json'), checks: Check[] = read('./data/solar-check.json');

test('a changed or broken answer from JPL is refused', () => {
  expect(() => parseVectors('Reference frame : Ecliptic of J2000.0\n$$SOE\n$$EOE')).toThrow('axes');
  expect(() => parseVectors('Reference frame : ICRF\n$$SOE\n2461406.5, A.D. 2027, 1, 2, 3, 4, 5,\n$$EOE')).toThrow('read');
  expect(() => parsePull('BODY10_GM = ( 1.3E+11 )')).toThrow('Mercury');
});

test('the numbers fit together: pulling on each other for 30 days takes every planet and the Moon where JPL says', () => {
  const b = solar.bodies.map((o) => ({ ...o, at: [...o.at] as V3, v: [...o.v] as V3 })), dt = 1200, n = b.length, a = b.map(() => [0, 0, 0]);
  const pull = () => { for (const x of a) x.fill(0); for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) { const d = [0, 1, 2].map((c) => b[j].at[c] - b[i].at[c]), r3 = Math.hypot(...d) ** 3; for (let c = 0; c < 3; c++) { a[i][c] += (b[j].gm * d[c]) / r3; a[j][c] -= (b[i].gm * d[c]) / r3; } } };
  pull(); for (let k = 0; k < (checks[0].days * 86400) / dt; k++) { b.forEach((o, i) => { for (let c = 0; c < 3; c++) { o.v[c] += (a[i][c] * dt) / 2; o.at[c] += o.v[c] * dt; } }); pull(); b.forEach((o, i) => { for (let c = 0; c < 3; c++) o.v[c] += (a[i][c] * dt) / 2; }); }
  for (const o of b) expect(Math.hypot(...o.at.map((x, c) => x - checks[0].at[o.name][c])), o.name).toBeLessThan(200e3);
});
