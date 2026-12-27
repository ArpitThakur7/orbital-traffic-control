import { expect, test } from 'vitest';
import { ALL, factsOf, matches, search } from '../src/filters.ts';
import type { SpaceObject } from '../shared/types.ts';

const o = (id: number, name: string, extra: Partial<SpaceObject> = {}): SpaceObject => ({ id, name, intl: '1998-067A', epoch: '', meanMotion: 15.49, ecc: 0.0005, inc: 51, raan: 0, argp: 0, ma: 0, bstar: 0, ndot: 0, nddot: 0, type: 'PAY', owner: 'US', launch: '', ops: '+', ...extra });
const list = [o(25544, 'ISS (ZARYA)'), o(35932, 'SWISSCUBE'), o(20580, 'HST'), o(101787, 'OBJECT D')];

test('search ranks an exact ID, then names that start with the text', () => {
  expect(search(list, 'iss')).toEqual([0, 1]);
  expect(search(list, '101787')).toEqual([3]);
  expect(search(list, '  ')).toEqual([]);
  expect(search(list, 'no such thing')).toEqual([]);
});

test('filters combine', () => {
  const x = factsOf(list[0]);
  expect(x).toMatchObject({ regime: 'LEO', band: 4 });
  expect(matches(list[0], x, ALL)).toBe(true);
  expect(matches(list[0], x, { ...ALL, band: 5 })).toBe(false);
  expect(matches(list[0], x, { ...ALL, owner: 'PRC' })).toBe(false);
  expect(matches(list[0], x, { ...ALL, types: ['DEB'] })).toBe(false);
});
