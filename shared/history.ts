import { DAY } from './decay.ts';

/** Days are counted from the launch of Sputnik 1. */
export const START = Date.UTC(1957, 9, 4);
export const dayOf = (iso: string) => Math.round((Date.parse(iso) - START) / (DAY * 1000));
export const dateOf = (day: number) => new Date(START + day * DAY * 1000);
export const NEVER = 65535;

/** What history.json holds. The orbits are in history.bin: every column one after the other, in the order of COLUMNS. */
export interface HistoryFile {
  /** Last day covered. */ today: number;
  n: number;
  /** Launches that reached orbit, by year from 1957. */ launches: number[];
  /** For the breakups named in EVENTS: pieces ever catalogued, and the launch's number in history.bin. */ pieces: Record<string, [count: number, launch: number]>;
}
/** born, gone: days. high, low: km, in steps of 100 above 60,000 km. tilt: hundredths of a degree. launch: a number shared by everything from one launch. */
export const COLUMNS = ['born', 'gone', 'high', 'low', 'tilt', 'launch', 'type'] as const;
export type History = HistoryFile & Record<(typeof COLUMNS)[number], Uint16Array>;
/** tilt when SATCAT has no orbit: the object is counted but not drawn. */
export const NO_ORBIT = 65535;

export function readHistory(file: HistoryFile, bytes: ArrayBuffer): History {
  if (bytes.byteLength !== file.n * COLUMNS.length * 2) throw new Error('history files do not match');
  return { ...file, ...(Object.fromEntries(COLUMNS.map((c, i) => [c, new Uint16Array(bytes, i * file.n * 2, file.n)])) as Record<(typeof COLUMNS)[number], Uint16Array>) };
}

/** How many of each type are in orbit on the first of every month: [satellites, rocket bodies, debris and unknown]. */
export function monthly(h: History) {
  const days: number[] = []; for (let y = 1957, m = 10; ; m++) { const d = Math.round((Date.UTC(y, m, 1) - START) / (DAY * 1000)); if (d > h.today) break; days.push(d); }
  days.push(h.today);
  const change = [0, 1, 2].map(() => new Int32Array(h.today + 2));
  for (let i = 0; i < h.n; i++) { const c = change[Math.min(2, h.type[i])]; c[h.born[i]]++; if (h.gone[i] <= h.today) c[h.gone[i]]--; }
  for (const c of change) for (let d = 1; d < c.length; d++) c[d] += c[d - 1];
  return { days, daily: change, counts: change.map((c) => days.map((d) => c[d])) };
}

export interface Event { day: number; title: string; text: (pieces: (launch: string) => string) => string; launch?: string[]; view?: 'near' | 'far' }
const at = (iso: string, title: string, text: Event['text'], more: Partial<Event> = {}): Event => ({ day: dayOf(iso), title, text, ...more });
export const EVENTS: Event[] = [
  at('1957-10-04', 'Sputnik 1', () => 'The first satellite, and the rocket stage that carried it.', { view: 'near' }),
  at('1961-04-12', 'Yuri Gagarin', () => 'The first person in orbit goes round once and lands the same day.', { view: 'near' }),
  at('1961-06-29', 'First explosion in orbit', (n) => `A leftover American rocket stage blows up. ${n('1961-015')} pieces from it have been catalogued.`, { launch: ['1961-015'], view: 'near' }),
  at('1964-08-19', 'Syncom 3', () => 'Bound for 35,786 km, where one lap takes a day and a satellite seems to hang still. A ring grows there.', { view: 'far' }),
  at('1978-02-22', 'First GPS satellite', () => 'Navigation satellites settle halfway out, at about 20,000 km.', { view: 'far' }),
  at('1979-07-11', 'Skylab falls', () => 'The first American space station comes down over Australia.', { view: 'near' }),
  at('1985-09-13', 'Solwind shot down', (n) => `An American missile test destroys a working satellite. ${n('1979-017')} pieces catalogued.`, { launch: ['1979-017'], view: 'near' }),
  at('1998-11-20', 'Space Station begins', () => 'Zarya, the first module of the International Space Station, reaches orbit.', { view: 'near' }),
  at('2007-01-11', 'Fengyun-1C', (n) => `China destroys its own weather satellite in a missile test. ${n('1999-025')} pieces catalogued, the most from any single breakup.`, { launch: ['1999-025'], view: 'near' }),
  at('2009-02-10', 'Iridium 33 hits Cosmos 2251', (n) => `Two whole satellites collide for the first time. ${n('1997-051')} and ${n('1993-036')} pieces catalogued.`, { launch: ['1997-051', '1993-036'], view: 'near' }),
  at('2019-05-24', 'Starlink begins', () => 'Sixty satellites go up on one rocket. Starlink alone goes on to outnumber every satellite launched before it.', { view: 'near' }),
  at('2021-11-15', 'Cosmos 1408', (n) => `Russia destroys a dead satellite in a missile test. ${n('1982-092')} pieces catalogued. Most have since fallen.`, { launch: ['1982-092'], view: 'near' }),
];

// The edit: how many seconds a year of history takes. Time slows around the marked events.
const BASE = 1.25, DWELL = 4.2, WIDTH = 75; // seconds a year; extra seconds at each event; days either side of it
export function pacing(today: number, marks = EVENTS.map((e) => e.day), base = BASE, dwell = DWELL, width = WIDTH) {
  const T = new Float64Array(today + 1);
  for (let d = 1; d <= today; d++) { let slow = base / 365.25; for (const m of marks) slow += (dwell / (width * Math.sqrt(2 * Math.PI))) * Math.exp(-(((d - m - width * 0.7) / width) ** 2) / 2); T[d] = T[d - 1] + slow; }
  const length = T[today];
  return {
    length,
    dayAt(t: number) { if (t >= length) return today; let lo = 0, hi = today; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= t) lo = m; else hi = m; } return lo + Math.max(0, (t - T[lo]) / (T[hi] - T[lo])); },
    timeAt(day: number) { const d = Math.min(today, Math.max(0, day)), k = Math.min(today - 1, Math.floor(d)); return T[k] + (T[k + 1] - T[k]) * (d - k); },
  };
}

/** Height of a circular orbit that has this many days left, from runs of our own drag model (shared/decay.ts), good to about 6 km. */
export const heightLeft = (days: number) => { const x = Math.log(Math.max(0, days) + 1); return 173 + 36.5 * x + 1.93 * x * x; };
