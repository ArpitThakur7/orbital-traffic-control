import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { aimed, apart, guess, partsOf } from '../shared/entry.ts';
import { EVENTS, strike } from '../shared/impact.ts';
import { band, readPeople, within } from '../shared/people.ts';
import type { SpaceObject } from '../shared/types.ts';
import { FOUND, STAGE, harm, link, makeScene, readSetup, type Setup } from '../src/impact.ts';
import { countryAt } from '../src/ui/places.ts';

const grid = await readPeople(new Blob([await readFile('public/ground/people.bin')])), hubble = { id: 20580, name: 'HST', type: 'PAY', inc: 28.5, meanMotion: 15.1, ecc: 0.0003 } as SpaceObject, find = (id: number) => (id === 20580 ? hubble : undefined);
const stage: Setup = { kind: 'craft', id: STAGE, kg: 920, lat: 39.689, lon: -95.65 };

test('the 1997 rocket stage: parts land near where they were found', () => {
  const s = makeScene(stage, find); if (s.kind !== 'fall') throw new Error('kind');
  for (const [name, [lat, lon]] of Object.entries(FOUND)) { const p = s.entry.parts.find((q) => q.part.name === name)!; expect(p.kg, name).toBeGreaterThan(0); expect(apart(p, { lat, lon }), name).toBeLessThan(230); }
  expect(harm(s.entry, grid)).toBeGreaterThan(1e-4); expect(harm(s.entry, grid)).toBeLessThan(0.05);
});

test('between a tenth and a half of a whole satellite reaches the ground, and it lands where it was aimed', () => {
  for (const [type, kg] of [['PAY', 11110], ['PAY', 575], ['R/B', 8900]] as const) {
    const parts = partsOf(type, kg), e = aimed(parts, 51.6, 20, 30, true, 'lands'), left = e.parts.reduce((n, p) => n + p.kg * p.part.count, 0);
    expect(parts.reduce((n, p) => n + p.kg * p.count, 0)).toBeCloseTo(kg, 3);
    expect(left / kg).toBeGreaterThan(0.08); expect(left / kg).toBeLessThan(0.5);
    const heavy = e.parts.filter((p) => p.kg > 0).sort((a, b) => b.kg - a.kg)[0]; expect(apart(heavy, { lat: 20, lon: 30 })).toBeLessThan(5);
  }
});

test('asteroid results stay close to the real events', () => {
  const hit = (key: string) => strike(EVENTS.find((e) => e.key === key)!.rock);
  expect(hit('chelyabinsk').burst).toBeGreaterThan(27); expect(hit('chelyabinsk').burst).toBeLessThan(34); expect(hit('chelyabinsk').mt).toBeCloseTo(0.5, 1);
  expect(hit('tunguska').burst).toBeGreaterThan(5); expect(hit('tunguska').burst).toBeLessThan(10); expect(hit('tunguska').crater).toBe(0);
  const pits = EVENTS.map((e) => strike(e.rock)).filter((h) => h.crater > 0).map((h) => h.crater).sort((a, b) => a - b); expect(pits[0]).toBeGreaterThan(1); expect(pits[0]).toBeLessThan(2); expect(pits.at(-1)).toBeGreaterThan(120);
});

test('the population map adds up, and circles only grow', () => {
  const all = within(grid, 0, 0, [20100])[0]; expect(all).toBeGreaterThan(7.8e9); expect(all).toBeLessThan(8.6e9);
  const [near, far] = within(grid, 28.61, 77.21, [10, 50]); expect(near).toBeGreaterThan(3e6); expect(far).toBeGreaterThan(near); expect(within(grid, -30, -120, [100])[0]).toBe(0);
  const b = band(grid, 51.6); expect(b.chance.reduce((n, x) => n + x, 0)).toBeCloseTo(1, 3); expect(b.people).toBeLessThan(all); expect(band(grid, 180 - 51.65).people).toBe(band(grid, 51.65).people);
});

test('places are in the right country', () => {
  expect(countryAt(39, -98)).toBe('United States of America'); expect(countryAt(22, 79)).toBe('India'); expect(countryAt(0, -30)).toBeUndefined(); expect(countryAt(66, -175)).toBe('Russia');
});

test('impact links survive a round trip, and bad ones become something that works', () => {
  const back = (s: Setup) => readSetup(link(s).slice(8).split('/'), find);
  for (const s of [stage, { kind: 'rock', rock: { wide: 340, density: 3000, kms: 12.6, angle: 45 }, lat: 23, lon: 12, heading: 90 }, { kind: 'craft', id: 20580, kg: 11110, lat: 26, lon: 78 }, { kind: 'piece', size: 0.5, am: 0.05, tilt: 51.6, lat: 20, lon: 30 }] as Setup[]) expect(back(s)).toEqual(s);
  for (const e of EVENTS) expect(readSetup([e.key], find)).toMatchObject({ kind: 'rock', known: { key: e.key } });
  for (const bad of [[''], ['nonsense'], ['object', '25544'], ['asteroid', 'x', '-1', '9e9', '', '999', 'NaN'], ['piece']]) { const s = makeScene(readSetup(bad, find), find); expect(Number.isFinite(s.lat) && Number.isFinite(s.lon)).toBe(true); }
});

test('a loose piece is flown alone all the way, so the lab and the ground screen agree', () => {
  for (const [size, am] of [[2.757, 0.0328], [0.4, 0.02], [0.3, 0.4]]) {
    const part = guess(size, am).part, e = aimed([part], 98.7, 21, 30, true, 'lands'), p = e.parts[0], s = makeScene({ kind: 'piece', size, am, tilt: 98.7, lat: 21, lon: 30 }, find);
    if (s.kind !== 'fall') throw new Error('kind'); expect(s.entry.parts[0].kg).toBeCloseTo(p.kg, 6);
    expect(p.kg).toBeLessThanOrEqual(part.kg); expect(p.path[0]).toBeCloseTo(0, 6); expect(p.steps).toBeGreaterThanOrEqual(2); expect(p.path).toHaveLength(p.steps * 7); expect(e.whole.path).toHaveLength(e.whole.steps * 7);
  }
  expect(aimed([guess(0.3, 0.4).part], 98.7, 21, 30, true, 'lands').parts[0].kg).toBe(0); // thin sheet never lands
});
