import { DELTA, HARMFUL, aimed, apart, fall, guess, launch, partsOf, toLatLon, type Part, type Reentry } from '../shared/entry.ts';
import { EVENTS, strike, zones, type Known, type Rock, type Strike, type Zone } from '../shared/impact.ts';
import { within, type Grid } from '../shared/people.ts';
import type { SpaceObject } from '../shared/types.ts';
import { canCrash, craftOf, massOf } from './lab.ts';
import type { Craft } from './scene/craft.ts';
import { countryAt } from './ui/places.ts';

/** What falls, and where. Everything here lives in the address, so any fall can be shared. */
export type Setup =
  | { kind: 'rock'; rock: Rock; lat: number; lon: number; heading: number; known?: Known }
  | { kind: 'craft'; id: number; kg: number; lat: number; lon: number }
  | { kind: 'piece'; size: number; am: number; tilt: number; lat: number; lon: number };
/** The real rocket stage that fell on the US in 1997. */
export const STAGE = 1997;
export const FOUND: Record<string, [lat: number, lon: number, place: string]> = { 'Propellant tank': [30.644, -97.622, 'Georgetown, Texas'], 'Large pressure ball': [29.712, -97.879, 'near Seguin, Texas'], 'Thrust chamber': [29.576, -97.92, 'near Seguin, Texas'], 'Glass fibre cloth': [36.249, -95.956, 'Turley, Oklahoma'] };

const places = (x: number, n: number) => String(+x.toFixed(n));
export const link = (s: Setup) => '#impact/' + (s.kind === 'rock' ? (s.known ? s.known.key : ['asteroid', places(s.rock.wide, 1), s.rock.density, places(s.rock.kms, 1), places(s.rock.angle, 0), places(s.lat, 3), places(s.lon, 3), places(s.heading, 0)].join('/'))
  : s.kind === 'craft' ? (s.id === STAGE ? 'rocket-1997' : ['object', s.id, places(s.kg, 1), places(s.lat, 3), places(s.lon, 3)].join('/')) : ['piece', places(s.size, 3), places(s.am, 4), places(s.tilt, 1), places(s.lat, 3), places(s.lon, 3)].join('/'));

const known = (k: Known): Setup => ({ kind: 'rock', rock: k.rock, lat: k.lat, lon: k.lon, heading: k.heading, known: k });

/** Reads a shared link. Anything out of range is pulled back in, and anything unreadable becomes Chelyabinsk. */
export function readSetup(parts: string[], find: (id: number) => SpaceObject | undefined): Setup {
  const [what, ...rest] = parts, n = rest.map((x) => (x === '' ? NaN : +x)), to = (i: number, lo: number, hi: number, other: number) => (Number.isFinite(n[i]) ? Math.min(hi, Math.max(lo, n[i])) : other), event = EVENTS.find((e) => e.key === what);
  if (event) return known(event);
  if (what === 'asteroid') return { kind: 'rock', rock: { wide: to(0, 5, 20000, 50), density: to(1, 500, 8000, 3000), kms: to(2, 11.2, 72, 20), angle: to(3, 10, 90, 45) }, lat: to(4, -89, 89, 40), lon: to(5, -180, 180, -3.7), heading: to(6, 0, 360, 90) };
  if (what === 'rocket-1997') return { kind: 'craft', id: STAGE, kg: 920, lat: 39.689, lon: -95.65 };
  if (what === 'object') { const o = find(n[0]); if (o && canCrash(o)) return { kind: 'craft', id: o.id, kg: to(1, 1, 30000, massOf(o)), lat: to(2, -89, 89, 0), lon: to(3, -180, 180, 0) }; }
  if (what === 'piece') return { kind: 'piece', size: to(0, 0.02, 10, 0.5), am: to(1, 0.002, 50, 0.05), tilt: to(2, 1, 179, 51.6), lat: to(3, -89, 89, 0), lon: to(4, -180, 180, 0) };
  return known(EVENTS[0]);
}

export type Scene = { lat: number; lon: number } & ({ kind: 'rock'; rock: Rock; hit: Strike; zones: Zone[]; heading: number } | { kind: 'fall'; craft: Craft; body: { kg: number; type: 'PAY' | 'R/B' }; entry: Reentry; tilt: number; name: string; /** Set when it is one loose piece. */ piece?: { size: number; am: number } });

export function makeScene(s: Setup, find: (id: number) => SpaceObject | undefined): Scene {
  if (s.kind === 'rock') { const hit = strike(s.rock, !s.known && !countryAt(s.lat, s.lon)); return { kind: 'rock', lat: s.lat, lon: s.lon, rock: s.rock, hit, zones: zones(hit), heading: s.heading }; }
  const o = s.kind === 'craft' ? find(s.id) : undefined, real = s.kind === 'craft' && s.id === STAGE, tilt = real ? 96.523 : s.kind === 'piece' ? s.tilt : (o?.inc ?? 51.6), type = real || o?.type === 'R/B' ? 'R/B' : 'PAY', one = s.kind === 'piece' ? guess(s.size, s.am) : null;
  const parts: Part[] = one ? [one.part] : real ? DELTA : partsOf(type, (s as { kg: number }).kg), entry = aimed(parts, tilt, s.lat, s.lon, !real, real ? 'breaks' : 'lands'); if (real) entry.parts = DELTA.map((p) => fall(p, launch(39.6888, -95.6504, 78.85, 7.697, 191.07, 0.58), 500)); // the breakup state worked out from radar
  const down = entry.parts.filter((p) => p.kg > 0), all = down.length ? down : entry.parts;
  // The middle of the strip where parts land.
  const [a, b] = all.reduce((m, p) => { const d = apart(p, entry.broke); return [d < m[0].d ? { d, p } : m[0], d > m[1].d ? { d, p } : m[1]]; }, [{ d: Infinity, p: all[0] }, { d: -1, p: all[0] }]), A = [Math.cos((a.p.lat * Math.PI) / 180), (a.p.lon * Math.PI) / 180, a.p.lat], B = [Math.cos((b.p.lat * Math.PI) / 180), (b.p.lon * Math.PI) / 180, b.p.lat], rad = Math.PI / 180;
  const mid = toLatLon([A[0] * Math.cos(A[1]) + B[0] * Math.cos(B[1]), A[0] * Math.sin(A[1]) + B[0] * Math.sin(B[1]), Math.sin(A[2] * rad) + Math.sin(B[2] * rad)]);
  return { kind: 'fall', ...mid, craft: one ? 'junk' : real ? 'rocket' : craftOf(o!), body: { kg: parts.reduce((n, p) => n + p.kg * p.count, 0), type }, entry, tilt, name: one ? one.looks : real ? 'Delta II rocket stage' : o!.name, piece: s.kind === 'piece' ? { size: s.size, am: s.am } : undefined };
}

/** Chance that a falling object hurts someone, from the people living within 40 km of each landing point. Small enough that chances add up. */
export const harm = (entry: Reentry, grid: Grid) => entry.parts.reduce((n, p) => n + (p.joules >= HARMFUL ? ((p.part.count * p.reach) / 1e6) * (within(grid, p.lat, p.lon, [40])[0] / (Math.PI * 1600)) : 0), 0);
/** The same with no idea where it will land. */
export const harmAnywhere = (entry: Reentry, people: number) => entry.parts.reduce((n, p) => n + (p.joules >= HARMFUL ? ((p.part.count * p.reach) / 1e6) * people : 0), 0);
/** Every country the landing strip or damage circle touches, by sampling it. */
export function countriesIn(s: Scene): string[] {
  const names = new Set<string>(), add = (lat: number, lon: number) => { const c = countryAt(lat, lon); if (c) names.add(c); };
  if (s.kind === 'fall') for (const p of s.entry.parts) { if (p.kg > 0) add(p.lat, p.lon); }
  else { const far = Math.min(6000, s.zones.find((z) => z.key === 'glass')?.km ?? s.zones.at(-1)?.km ?? 0), rad = Math.PI / 180; add(s.lat, s.lon); for (let k = 1; k <= 8; k++) for (let a = 0; a < 24; a++) { const d = (far * k) / 8 / 6371, h = a * 15 * rad, la = Math.asin(Math.sin(s.lat * rad) * Math.cos(d) + Math.cos(s.lat * rad) * Math.sin(d) * Math.cos(h)); add(la / rad, (((s.lon * rad + Math.atan2(Math.sin(h) * Math.sin(d) * Math.cos(s.lat * rad), Math.cos(d) - Math.sin(s.lat * rad) * Math.sin(la))) / rad + 540) % 360) - 180); } }
  return [...names];
}
