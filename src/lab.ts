import { gstime } from 'satellite.js';
import { cosmos2251, crash2009, crossing, iridium33, passingOver } from '../shared/breakup.ts';
import { state, type State } from '../shared/encounter.ts';
import { YEAR } from '../shared/decay.ts';
import { EARTH_KM, altitudes, toRecord } from '../shared/orbit.ts';
import { first, works, type SpaceObject } from '../shared/types.ts';
import type { Craft } from './scene/craft.ts';
import { SHELL_KM, SHELLS, TIMES, type Sim } from './workers/breakup.ts';

export interface Side { name: string; kg: number; type: 'PAY' | 'R/B'; craft: Craft; orbit: State }
export interface Crash { a: Side; b: Side; kms: number; at: number; gmst: number; seed: number; /** Share of each object that breaks: 1 is a full hit. */ overlap: number; real: boolean }

// Launch or dry masses in kg, from public sources, for series worth offering. Everything else starts at a typical 500 kg.
const KNOWN: [string, number, Craft][] = [['HST', 11110, 'telescope'], ['STARLINK', 575, 'starlink'], ['ONEWEB', 148, 'satellite'], ['IRIDIUM', 860, 'iridium'], ['FLOCK', 5, 'cubesat'], ['LEMUR', 5, 'cubesat'], ['KUIPER', 570, 'starlink'], ['LANDSAT', 2700, 'satellite'], ['SENTINEL-1', 2300, 'satellite'], ['NOAA 2', 2300, 'satellite'], ['METOP', 4090, 'satellite'], ['GLOBALSTAR', 600, 'satellite'], ['ORBCOMM', 172, 'satellite']];
const STATION = /\bISS\b|^CSS\b|SOYUZ|SHENZHOU|TIANZHOU|DRAGON|PROGRESS|CYGNUS|STARLINER|HTV/i;

export function massOf(o: SpaceObject) { return KNOWN.find(([n]) => o.name.startsWith(n))?.[1] ?? (o.type === 'R/B' ? 2000 : 500); }
export const craftOf = (o: SpaceObject): Craft => KNOWN.find(([n]) => o.name.startsWith(n))?.[2] ?? (o.type === 'R/B' ? 'rocket' : 'satellite');
/** Satellites and rocket bodies in low orbit. Stations with people aboard are left out. */
export const canCrash = (o: SpaceObject) => (o.type === 'PAY' || o.type === 'R/B') && o.meanMotion > 11.25 && !STATION.test(o.name);

/** hitKg 0: it explodes by itself. other: catalog number of a real object that hits it, 0 for a loose piece. */
export interface Setup { id: number; kg: number; hitKg: number; kms: number; seed: number; overlap: number; other: number }
export const REAL = 2009;
export const link = (s: Setup) => (s.id === REAL ? '#lab/2009' : `#lab/${[s.id, s.kg, s.hitKg, +s.kms.toFixed(2), s.seed, ...(s.overlap < 1 || s.other ? [s.overlap] : []), ...(s.other ? [s.other] : [])].join('/')}`);
const within = (x: number, lo: number, hi: number, other: number) => (Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : other);

/** Reads a shared link. Anything out of range is pulled back in. */
export function readSetup(parts: string[], find: (id: number) => SpaceObject | undefined): Setup {
  const [id, kg, hit, kms, seed, overlap, second] = parts.map((x) => (x === '' ? NaN : +x)), o = find(id);
  if (!o || !canCrash(o)) return { id: REAL, kg: 900, hitKg: 556, kms: 11.6, seed: 1, overlap: 1, other: 0 };
  const p = find(second), other = p && p.id !== id && canCrash(p) ? p.id : 0;
  return { id, kg: within(kg, 1, 20000, massOf(o)), hitKg: hit === 0 ? 0 : within(hit, 0.01, other ? 20000 : 5000, 1), kms: within(kms, 0.1, 15.6, 10), seed: within(Math.floor(seed), 1, 1e6, 1), overlap: hit === 0 ? 1 : within(overlap, 0.05, 1, 1), other: hit === 0 ? 0 : other };
}

export function makeCrash(s: Setup, find: (id: number) => SpaceObject | undefined): Crash | null {
  if (s.id === REAL) {
    const gmst = gstime(new Date(crash2009)), A = cosmos2251(gmst), B = iridium33(gmst);
    return { a: { name: 'Iridium 33', kg: 556, type: 'PAY', craft: 'iridium', orbit: B }, b: { name: 'Cosmos 2251', kg: 900, type: 'PAY', craft: 'strela', orbit: A }, kms: Math.hypot(A[3] - B[3], A[4] - B[4], A[5] - B[5]), at: crash2009, gmst, seed: 1, overlap: 1, real: true };
  }
  const o = find(s.id), second = s.other ? find(s.other) : undefined; if (!o) return null;
  let at = Math.floor(Date.now() / 60e3) * 60e3; const rec = toRecord(o); let orbit = state(rec, at);
  // Two real objects can only meet at a latitude both reach. Wait, up to a lap, until the target is there.
  const reach = second ? Math.min(second.inc, 180 - second.inc) - 1 : 90; for (let k = 0; k < 110 && orbit && Math.abs(Math.asin(orbit[2] / Math.hypot(orbit[0], orbit[1], orbit[2]))) * 57.2958 > reach; k++) orbit = state(rec, (at += 60e3));
  if (!orbit) return null;
  const base = { a: { name: o.name, kg: s.kg, type: o.type as 'PAY' | 'R/B', craft: craftOf(o), orbit }, at, gmst: gstime(new Date(at)), seed: s.seed, overlap: s.overlap, real: false };
  if (second) { const m = meetings(orbit, second.inc), pick = Math.abs(m[0].kms - s.kms) <= Math.abs(m[1].kms - s.kms) ? m[0] : m[1]; return { ...base, b: { name: second.name, kg: s.hitKg, type: second.type as 'PAY' | 'R/B', craft: craftOf(second), orbit: pick.orbit }, kms: pick.kms }; }
  return { ...base, b: !s.hitKg ? { name: '', kg: 0, type: 'PAY', craft: 'junk', orbit } : { name: s.hitKg < 100 ? 'Piece of debris' : 'Dead rocket stage', kg: s.hitKg, type: s.hitKg < 100 ? 'PAY' : 'R/B', craft: s.hitKg < 100 ? 'junk' : 'rocket', orbit: crossing(orbit, s.kms) }, kms: s.hitKg ? s.kms : 0 };
}

/** The two ways an object with this tilt can cross the target's path: on its way north, or on its way south. Faster one first. Its height is moved to the target's. */
export function meetings(target: State, tilt: number) {
  const r = Math.hypot(target[0], target[1], target[2]), lat = (Math.asin(target[2] / r) * 180) / Math.PI, lon = (Math.atan2(target[1], target[0]) * 180) / Math.PI;
  return [true, false].map((north) => { const orbit = passingOver(lat, lon, r - EARTH_KM, tilt, north, 0); return { north, orbit, kms: Math.max(0.1, Math.hypot(orbit[3] - target[3], orbit[4] - target[4], orbit[5] - target[5])) }; }).sort((a, b) => b.kms - a.kms);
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
