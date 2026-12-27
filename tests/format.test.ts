import { expect, test } from 'vitest';
import { chance, gap, until } from '../src/ui/format.ts';

test('says distances, times and chances the way people do', () => {
  expect([gap(0.0114), gap(1.26), gap(1234)]).toEqual(['11 m', '1.3 km', '1,234 km']);
  expect([until(20e3), until(90 * 60e3), until(-5 * 60e3), until(74 * 3600e3)]).toEqual(['now', 'in 1 h 30 min', '5 min ago', 'in 3 days 2 h']);
  expect([chance(1), chance(0.045), chance(1.147e-7)]).toEqual(['up to certain', 'up to 4.5%', 'up to 1 in 8,700,000']);
});
