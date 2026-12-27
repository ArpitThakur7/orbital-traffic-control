import { expect, test } from 'vitest';
import { buildHistory } from '../job/history.ts';
import { NEVER, NO_ORBIT, dateOf, dayOf, monthly, pacing, readHistory } from '../shared/history.ts';

const HEAD = 'OBJECT_NAME,OBJECT_ID,NORAD_CAT_ID,OBJECT_TYPE,LAUNCH_DATE,DECAY_DATE,INCLINATION,APOGEE,PERIGEE,ORBIT_CENTER';
const read = (lines: string[], today = '2010-06-01') => { const { file, bytes } = buildHistory([HEAD, ...lines].join('\n'), today); return readHistory(file, bytes.buffer as ArrayBuffer); };

test('debris appears when it was catalogued, not when its parent was launched', () => {
  const h = read(['A,1999-025A,100,PAY,1999-05-10,,98.7,860,840,EA', 'B,2007-001A,200,PAY,2007-01-10,,97,600,600,EA', 'A DEB,1999-025C,201,DEB,1999-05-10,,98.9,900,700,EA', 'A DEB,1999-025D,202,DEB,1999-05-10,2006-01-01,98.9,900,700,EA']);
  expect([...h.born].map((d) => dateOf(d).toISOString().slice(0, 10))).toEqual(['1999-05-10', '2007-01-10', '2007-01-10', '2006-01-01']); // never after it fell
  expect(h.pieces['1999-025']).toEqual([2, h.launch[0]]);
});

test('leaves out what is not circling the Earth, and fills a missing orbit only from the same launch', () => {
  const h = read(['MOON,1959-012A,1,PAY,1959-09-12,,,,,MO', 'X,1960-001A,2,PAY,1960-01-01,1961-01-01,51.6,300,200,EA', 'Y,1960-001B,3,R/B,1960-01-01,1960-02-01,,,,EA', 'Z,1960-002A,4,PAY,1960-03-01,,,,,EA', 'DOCKED,1960-003A,5,PAY,1960-04-01,,51.6,400,400,25544']);
  expect(h.n).toBe(4);
  expect([...h.tilt]).toEqual([5160, 5160, NO_ORBIT, 5160]);
  expect(h.gone[2]).toBe(NEVER);
  expect(h.launches[1959 - 1957]).toBe(1); // it was still a launch
});

test('counts what is up, day by day', () => {
  const h = read(['X,1960-001A,2,PAY,1960-01-10,1960-03-15,51,300,200,EA', 'Y,1960-001B,3,R/B,1960-01-10,,51,300,200,EA'], '1960-04-10'), m = monthly(h), feb = m.days.indexOf(dayOf('1960-02-01'));
  expect(m.counts.map((c) => c[feb])).toEqual([1, 1, 0]);
  expect(m.counts.map((c) => c.at(-1))).toEqual([0, 1, 0]);
});

test('film time and dates turn into each other, and never run backward', () => {
  const p = pacing(25000);
  for (const d of [0, 700, 9000, 18000, 24999]) expect(p.dayAt(p.timeAt(d))).toBeCloseTo(d, 3);
  for (let t = 1; t < p.length; t++) expect(p.dayAt(t)).toBeGreaterThan(p.dayAt(t - 1));
});
