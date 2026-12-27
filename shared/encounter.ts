import { sgp4, type SatRec } from 'satellite.js';

const JD_UNIX = 2440587.5;
export const LIMIT_KM = 5;
/** Below this relative speed two objects are flying together (docked, or in formation), not passing. */
export const FORMATION_KMS = 0.01;

export type State = [number, number, number, number, number, number];
export type V3 = [number, number, number];

/** Position (km) and velocity (km/s) at a time that may include fractions of a millisecond. */
export function state(rec: SatRec, ms: number): State | null {
  const s = sgp4(rec, (ms / 86400e3 + JD_UNIX - rec.jdsatepoch) * 1440);
  return s && Number.isFinite(s.position.x) ? [s.position.x, s.position.y, s.position.z, s.velocity.x, s.velocity.y, s.velocity.z] : null;
}

export const minus = (a: State, b: State) => a.map((x, i) => x - b[i]) as State;
export const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: ArrayLike<number>, b: ArrayLike<number>): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: ArrayLike<number>): V3 => { const n = Math.hypot(a[0], a[1], a[2]); return [a[0] / n, a[1] / n, a[2] / n]; };
const vel = (s: State): V3 => [s[3], s[4], s[5]];

export interface Closest { t: number; d: number; v: number }

/** The moment between lo and hi when the gap stops closing and starts opening. Null when there is none. */
export function closest(a: SatRec, b: SatRec, lo: number, hi: number): Closest | null {
  const rel = (ms: number) => { const p = state(a, ms), q = state(b, ms); return p && q ? minus(p, q) : null; };
  const rate = (r: State) => dot(r, vel(r)), s = rel(lo), e = rel(hi);
  if (!s || !e || rate(s) > 0 || rate(e) <= 0) return null;
  while (hi - lo > 0.25) { const m = (lo + hi) / 2, r = rel(m); if (!r) return null; if (rate(r) > 0) hi = m; else lo = m; }
  const t = (lo + hi) / 2, r = rel(t);
  return r && { t, d: Math.hypot(r[0], r[1], r[2]), v: Math.hypot(r[3], r[4], r[5]) };
}

/** Radius in metres. These are the sizes CelesTrak's published probabilities imply; real sizes are not in the public catalog. */
export const radius = (name: string) => (name.startsWith('STARLINK') ? 10 : 1);

/**
 * Highest collision probability any position error could give this miss distance (Alfano's method, as CelesTrak uses it).
 * Errors are assumed three times larger along the direction of travel. It is a ceiling, not the actual chance.
 */
export function maxProbability(a: State, b: State, radiusM: number) {
  const r = minus(a, b), d = Math.hypot(r[0], r[1], r[2]) * 1000;
  if (d <= radiusM) return 1;
  const w = unit(vel(r)), e1 = unit(cross(w, Math.abs(w[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), e2 = cross(w, e1);
  let xx = 2, yy = 2, xy = 0; // both error shapes added up, seen along the approach direction
  for (const s of [a, b]) { const track = cross(unit(cross(s, vel(s))), unit(s)), x = dot(track, e1), y = dot(track, e2); xx += 8 * x * x; yy += 8 * y * y; xy += 8 * x * y; }
  const mid = (xx + yy) / 2, half = Math.hypot((xx - yy) / 2, xy);
  return Math.min(1, (Math.sqrt((mid + half) / (mid - half)) * radiusM ** 2) / (Math.E * d * d));
}

/** One close approach as published: ids, time (ms), miss distance (km), relative speed (km/s), height (km), maximum probability. */
export type EventRow = [a: number, b: number, t: number, d: number, v: number, alt: number, p: number];

export interface ConjunctionFile {
  screenedAt: string; catalogAt: string; from: number; to: number; objects: number;
  totals: { all: number; formation: number; sameFleet: number; listed: number; under1km: number; under100m: number };
  bands: number[]; groups: string[]; matrix: number[][]; events: EventRow[];
}

export interface AccuracyRun { at: string; compared: number; found: number }
export interface AccuracyFile extends AccuracyRun {
  theirsAt: string; from: number; to: number; formation: number;
  distanceM: { p50: number; p99: number }; timeMs: { p50: number; p99: number }; probability: { p50: number; p99: number };
  differences: { upTo: number; n: number }[];
  drift: { day: number; n: number; median: number; p90: number }[];
  missed: { a: string; b: string; t: number; d: number; v: number }[];
  history: AccuracyRun[];
}
