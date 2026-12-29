import * as THREE from 'three';
import { expect, test } from 'vitest';
import type { V3 } from '../shared/sim.ts';
import { across, airOf, lightAt, patch, type Look, type Planet } from '../src/scene/world/air.ts';

const at: V3 = [0, 0, 0], sea = { level: 6.371e6, kgm3: 1000 };
const EARTH: Planet = { id: 'earth', gm: 3.986e14, radius: 6.371e6, at, sea, air: { pascal: 101325, kelvin: 288, gas: 0.02897 }, tint: [0.1, 0.12, 0.08] };
const MARS: Planet = { id: 'mars', gm: 4.2828e13, radius: 3.3895e6, at, sea: null, air: { pascal: 610, kelvin: 210, gas: 0.0434 }, tint: [0.36, 0.17, 0.08] };
const VENUS: Planet = { id: 'venus', gm: 3.2486e14, radius: 6.0518e6, at, sea: null, air: { pascal: 9.2e6, kelvin: 735, gas: 0.0434 }, tint: [0, 0, 0] };
const MOON: Planet = { id: 'moon', gm: 4.9049e12, radius: 1.7374e6, at, sea: null, air: null, tint: [0.12, 0.12, 0.12] };

test('scale height and thickness of the air come from pressure, warmth, gas and gravity', () => {
  expect(airOf(EARTH).tall / 1000).toBeCloseTo(8.4, 1); expect(airOf(MARS).tall / 1000).toBeCloseTo(10.8, 1); expect(airOf(VENUS).tall / 1000).toBeCloseTo(15.9, 1);
  expect(airOf(EARTH).tauR[1]).toBeGreaterThan(0.09); expect(airOf(EARTH).tauR[1]).toBeLessThan(0.105); // measured: 0.097 at 550 nm
  expect(airOf(VENUS).tauR[1]).toBeGreaterThan(14); expect(airOf(VENUS).tauR[1]).toBeLessThan(17);
  expect(airOf(EARTH).tauO[1]).toBeGreaterThan(0); expect(airOf({ ...EARTH, id: 'x' }).tauO[1]).toBe(0);
  expect(airOf(MOON).tauR).toEqual([0, 0, 0]);
});

/** The slow way: adds the air up along the ray in small steps. */
function added(k: Look, h: number, mu: number) {
  const r = k.R + h, sum = [0, 0, 0], tent = (y: number) => Math.max(0, 1 - Math.abs(y - 25e3) / 15e3) / 15e3; let s = 0;
  while (true) { const ds = 100 + s * 0.002, m = s + ds / 2, y = Math.sqrt(r * r + 2 * r * mu * m + m * m) - k.R; if (y > 25 * k.tall && mu * r + m > 0) return sum; sum[0] += (Math.exp(-y / k.tall) / k.tall) * ds; sum[1] += (Math.exp(-y / k.haze) / k.haze) * ds; sum[2] += tent(y) * ds; s += ds; }
}
test('air between a point and the Sun: the short formula agrees with adding it up', () => {
  for (const p of [EARTH, MARS, VENUS]) for (const [h, mu] of [[0, 1], [0, 0.5], [0, 0.1], [0, 0], [3000, 0.02], [12e3, -0.04], [30e3, -0.08], [60e3, -0.1]]) {
    const k = airOf(p), slow = added(k, h, mu), quick = across(k, h, mu);
    expect(Math.abs(quick[0] / slow[0] - 1), `${p.id} air ${h} ${mu}`).toBeLessThan(0.02);
    for (let c = 0; c < 3; c++) expect(Math.abs(Math.exp(-k.tauH[c] * quick[1]) - Math.exp(-k.tauH[c] * slow[1])), `${p.id} haze ${h} ${mu}`).toBeLessThan(0.02);
    if (p === EARTH) expect(Math.abs(Math.exp(-k.tauO[1] * quick[2]) - Math.exp(-k.tauO[1] * slow[2])), `ozone ${h} ${mu}`).toBeLessThan(0.04); // a thin shell stands in for the layer, so it is rougher
  }
});

test('light at the ground follows 1 / (1 + 0.75 x depth), so Venus gets about 8% and is lit orange', () => {
  const k = { ...airOf(VENUS), tauH: [0, 0, 0] as V3 }, l = lightAt(k, 0, 2 / 3), all = l.down.map((d, c) => (d + l.sun[c] * (2 / 3)) / (2 / 3));
  for (let c = 0; c < 3; c++) expect(all[c]).toBeCloseTo(1 / (1 + 0.75 * k.tauR[c]), 2);
  expect(all[1]).toBeGreaterThan(0.06); expect(all[1]).toBeLessThan(0.1); expect(all[0]).toBeGreaterThan(2 * all[2]);
});

test('no light is made or lost on the way down through clear air', () => {
  const k = { ...airOf(EARTH), tauH: [0, 0, 0] as V3, tauO: [0, 0, 0] as V3 }, mu = 0.7, net = (h: number) => { const l = lightAt(k, h, mu); return l.sun.map((s, c) => s * mu + l.down[c] - l.up[c]); };
  for (let c = 0; c < 3; c++) for (const h of [2e3, 8e3, 20e3, 60e3]) expect(net(h)[c] / net(0)[c]).toBeCloseTo(1, 2);
});

test('sunset is red, night is dark, and the planet throws a shadow', () => {
  const k = airOf(EARTH), low = lightAt(k, 2, 0.02); expect(low.sun[0]).toBeGreaterThan(5 * low.sun[2]);
  expect(lightAt(k, 2, -0.3).sun[0]).toBe(0); expect(lightAt(k, 2, -0.3).down[1]).toBeLessThan(1e-5);
  expect(lightAt(k, 4e5, -0.2).sun[1]).toBeGreaterThan(0.9); expect(lightAt(k, 4e5, -0.5).sun[1]).toBe(0);
});

test('sea haze lies on the water: ground far below the average radius is not dark at noon when the sea is lower still', () => {
  const deep = airOf({ ...EARTH, sea: { level: 6.371e6 - 9000, kgm3: 1000 } }); expect(lightAt(deep, -7800, 0.42).sun[1]).toBeGreaterThan(0.4);
});

test('no air: full sun, no sky light, only what the ground throws back', () => {
  const l = lightAt(airOf(MOON), 2, 0.5); expect(l.sun).toEqual([1, 1, 1]); expect(l.down[0]).toBeCloseTo(0, 6); expect(l.up[0]).toBeCloseTo(0.06, 3);
  expect(lightAt(airOf(MOON), 2, -0.1).sun[0]).toBe(0);
});

test('the places in three.js where ground takes its light are still there', () => {
  const out = patch(THREE.ShaderLib.standard.fragmentShader);
  expect(out).toContain('directLight.color = beam'); expect(out).toContain('irradiance += mix(under, over'); expect(out).toContain('struct Air');
});

test('the light is a sensible number everywhere, also in deep valleys and at night, with air and without', () => {
  const broken: string[] = [];
  for (const p of [EARTH, MARS, VENUS, MOON]) for (const h of [-9000, -1300, -300, 0, 90, 150, 9000, 1e6]) for (const mu of [-1, -0.2, 0, 0.001, 0.5, 1]) { const l = lightAt(airOf(p), h, mu); if (![...l.sun, ...l.down, ...l.up].every((x) => x >= 0 && x < 1.5)) broken.push(`${p.id}, ${h} m, ${mu}: ${JSON.stringify(l)}`); }
  expect(broken).toEqual([]);
});
