import { gstime } from 'satellite.js';
import { cosmos2251, crash2009, crossing, iridium33 } from '../shared/breakup.ts';
import { state, type State } from '../shared/encounter.ts';
import { YEAR } from '../shared/decay.ts';
import { EARTH_KM, altitudes, toRecord } from '../shared/orbit.ts';
import { first, works, type SpaceObject } from '../shared/types.ts';
import type { Craft } from './scene/craft.ts';
import { SHELL_KM, SHELLS, TIMES, type Sim } from './workers/breakup.ts';

export interface Side { name: string; kg: number; type: 'PAY' | 'R/B'; craft: Craft; orbit: State }
export interface Crash { a: Side; b: Side; kms: number; at: number; gmst: number; seed: number; real: boolean }

// Launch or dry masses in kg, from public sources, for series worth offering. Everything else starts at a typical 500 kg.
const KNOWN: [string, number, Craft][] = [['HST', 11110, 'telescope'], ['STARLINK', 575, 'starlink'], ['ONEWEB', 148, 'satellite'], ['IRIDIUM', 860, 'iridium'], ['FLOCK', 5, 'cubesat'], ['LEMUR', 5, 'cubesat'], ['KUIPER', 570, 'starlink'], ['LANDSAT', 2700, 'satellite'], ['SENTINEL-1', 2300, 'satellite'], ['NOAA 2', 2300, 'satellite'], ['METOP', 4090, 'satellite'], ['GLOBALSTAR', 600, 'satellite'], ['ORBCOMM', 172, 'satellite']];
const STATION = /\bISS\b|^CSS\b|SOYUZ|SHENZHOU|TIANZHOU|DRAGON|PROGRESS|CYGNUS|STARLINER|HTV/i;

export function massOf(o: SpaceObject) { return KNOWN.find(([n]) => o.name.startsWith(n))?.[1] ?? (o.type === 'R/B' ? 2000 : 500); }
const craftOf = (o: SpaceObject): Craft => KNOWN.find(([n]) => o.name.startsWith(n))?.[2] ?? (o.type === 'R/B' ? 'rocket' : 'satellite');
/** Satellites and rocket bodies in low orbit. Stations with people aboard are left out. */
export const canCrash = (o: SpaceObject) => (o.type === 'PAY' || o.type === 'R/B') && o.meanMotion > 11.25 && !STATION.test(o.name);

export interface Setup { id: number; kg: number; hitKg: number; kms: number; seed: number }
export const REAL = 2009;
export const link = (s: Setup) => (s.id === REAL ? '#lab/2009' : `#lab/${[s.id, s.kg, s.hitKg, s.kms, s.seed].join('/')}`);
const within = (x: number, lo: number, hi: number, other: number) => (Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : other);

/** Reads a shared link. Anything out of range is pulled back in. */
export function readSetup(parts: string[], find: (id: number) => SpaceObject | undefined): Setup {
  const [id, kg, hit, kms, seed] = parts.map((x) => (x === '' ? NaN : +x)), o = find(id);
  if (!o || !canCrash(o)) return { id: REAL, kg: 900, hitKg: 556, kms: 11.6, seed: 1 };
  return { id, kg: within(kg, 1, 20000, massOf(o)), hitKg: within(hit, 0.01, 5000, 1), kms: within(kms, 1, 15, 10), seed: within(Math.floor(seed), 1, 1e6, 1) };
}

export function makeCrash(s: Setup, find: (id: number) => SpaceObject | undefined): Crash | null {
  if (s.id === REAL) {
    const gmst = gstime(new Date(crash2009)), A = cosmos2251(gmst), B = iridium33(gmst);
    return { a: { name: 'Iridium 33', kg: 556, type: 'PAY', craft: 'iridium', orbit: B }, b: { name: 'Cosmos 2251', kg: 900, type: 'PAY', craft: 'strela', orbit: A }, kms: Math.hypot(A[3] - B[3], A[4] - B[4], A[5] - B[5]), at: crash2009, gmst, seed: 1, real: true };
  }
  const o = find(s.id), at = Math.floor(Date.now() / 60e3) * 60e3, orbit = o && state(toRecord(o), at);
  if (!o || !orbit) return null;
  return { a: { name: o.name, kg: s.kg, type: o.type as 'PAY' | 'R/B', craft: craftOf(o), orbit }, b: { name: s.hitKg < 100 ? 'Piece of debris' : 'Dead rocket stage', kg: s.hitKg, type: s.hitKg < 100 ? 'PAY' : 'R/B', craft: s.hitKg < 100 ? 'junk' : 'rocket', orbit: crossing(orbit, s.kms) }, kms: s.kms, at, gmst: gstime(new Date(at)), seed: s.seed, real: false };
}

export interface Risk { fleet: string; satellites: number; /** Expected passes under 5 km a week, for the whole fleet. */ passes: number }
/** Crossing speed we assume between a satellite and a piece, in km/s. Typical for low orbits at mixed angles. */
const CROSSING = 10;

/** Which working satellites would fly through the cloud a year after the crash, once it has spread around the Earth. */
export function atRisk(sim: Pick<Sim, 'density'>, objects: SpaceObject[]): Risk[] {
  const k = TIMES.findIndex((t) => t >= YEAR), fleets = new Map<string, Risk>(), tube = Math.PI * 25 * CROSSING * 7 * 86400;
  for (const o of objects) {
    if (o.type !== 'PAY' || !works(o) || altitudes(o.meanMotion, o.ecc).perigee > SHELLS * SHELL_KM) continue;
    const a = (altitudes(o.meanMotion, o.ecc).perigee + altitudes(o.meanMotion, o.ecc).apogee) / 2 + EARTH_KM;
    let near = 0;
    for (let j = 0; j < 12; j++) { const s = Math.floor((a * (1 - o.ecc * Math.cos(((j + 0.5) / 12) * Math.PI)) - EARTH_KM) / SHELL_KM); if (s >= 0 && s < SHELLS) near += sim.density[k * SHELLS + s] / 12; }
    const name = o.name.startsWith('ISS') || o.name.startsWith('CSS') ? 'Space stations' : first(o), f = fleets.get(name) ?? { fleet: name, satellites: 0, passes: 0 };
    f.satellites++; f.passes += near * tube; fleets.set(name, f);
  }
  return [...fleets.values()].filter((f) => f.passes > 0).sort((x, y) => y.passes - x.passes);
}
