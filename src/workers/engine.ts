import { orbitOf, placeOf } from '../../shared/breakup.ts';
import { MU } from '../../shared/decay.ts';
import { STATION, kgOf, readLeo, type Leo, type LeoFile } from '../../shared/leo.ts';
import { BAND, BANDS, MODELS, NEW, OLD, ROOM, SAT, STAGE, World, alone, type Forces, type Happening, type Laws } from '../../shared/engine.ts';
import { EARTH_KM, stateAt, toRecord } from '../../shared/orbit.ts';
import type { SpaceObject } from '../../shared/types.ts';

export type Order =
  | { make: { objects: SpaceObject[]; leo: LeoFile | null; at: number } }
  | { go: number }
  | { laws: Partial<Laws> }
  | { watch: number; /** m/s forward, up and to the left */ plan: number[] }
  | { push: number; dv: number[] }
  | { blast: number }
  | { throwAt: number }
  | { add: { model: number; count: number; km: number; tilt: number; /** where round the Earth to start, in radians */ az: number } }
  | { rest: true }
  | { smash: number };
export interface Watch { i: number; name: string; type: number; kg: number; size: number; km: number; kms: number; low: number; high: number; minutes: number; forces: Forces; path: Float32Array<ArrayBuffer>; planned: Float32Array<ArrayBuffer> | null }
export interface Frame {
  t: number; n: number; pos: Float32Array<ArrayBuffer>; vel: Float32Array<ArrayBuffer>;
  /** Only when something came or went: what each object is, and when it was made, in seconds from the start. */ crowd: { type: Uint8Array<ArrayBuffer>; born: Float32Array<ArrayBuffer> } | null; names: [number, string, number][];
  counts: number[]; heights: Uint16Array<ArrayBuffer>; crashes: number; burned: number; gone: number; passes: number; closest: World['closest']; happened: Happening[]; left: number;
  /** Milliseconds this took to work out, and moves of one object by one step. */ took: number; moves: number;
  watch: Watch | null; still: boolean; added: number;
}

let world: World, start = 0, rest: Leo | null = null, have = new Set<number>(), told = '', names: [number, string, number][] = [], watch = -1, plan = [0, 0, 0], drawn = 0, moves = 0, added = -1, yours = 0;
const put = (o: Parameters<World['add']>[0], id = 0) => { const i = world.add(o); if (i >= 0) names.push([i, o.name, id]); return i; };

/** Turns forward, up and left (m/s) into the frame the engine uses (km/s). */
function turned(s: number[], [ahead, up, left]: number[]) {
  const r = Math.hypot(s[0], s[1], s[2]), U = [s[0] / r, s[1] / r, s[2] / r], v = Math.hypot(s[3], s[4], s[5]) || 1, F = [s[3] / v, s[4] / v, s[5] / v], L = [U[1] * F[2] - U[2] * F[1], U[2] * F[0] - U[0] * F[2], U[0] * F[1] - U[1] * F[0]];
  return [0, 1, 2].map((c) => (F[c] * ahead + U[c] * up + L[c] * left) / 1000);
}
const pushed = (s: number[], dv: number[]) => { const d = turned(s, dv); return [s[0], s[1], s[2], s[3] + d[0], s[4] + d[1], s[5] + d[2]]; };

/** The way ahead for one lap, flown by the engine itself. */
function path(i: number, s: number[]) {
  const g = Math.max(1e-6, world.laws.gravity), lap = s[0] ** 2 + s[1] ** 2 + s[2] ** 2, v2 = s[3] ** 2 + s[4] ** 2 + s[5] ** 2, a = 1 / (2 / Math.sqrt(lap) - v2 / (MU * g)), time = a > 0 ? Math.min(3 * 86400, 2 * Math.PI * Math.sqrt(a ** 3 / (MU * g))) : 6 * 3600, one = alone(world, i, s), pts: number[] = [];
  for (let k = 0; k <= 200 && one.up[0]; k++) { pts.push(one.pos[0], one.pos[1], one.pos[2]); one.advance(time / 200, false); }
  return Float32Array.from(pts);
}

function look(): Watch | null {
  if (watch < 0 || !world.up[watch]) return null;
  const s = world.state(watch), r = Math.hypot(s[0], s[1], s[2]), g = Math.sqrt(world.laws.gravity) || 1e-9, o = orbitOf([s[0], s[1], s[2], s[3] / g, s[4] / g, s[5] / g]);
  return { i: watch, name: world.names[watch], type: world.type[watch], kg: world.kg[watch], size: world.size[watch], km: r - EARTH_KM, kms: Math.hypot(s[3], s[4], s[5]), low: o ? o.a * (1 - o.e) - EARTH_KM : NaN, high: o ? o.a * (1 + o.e) - EARTH_KM : Infinity, minutes: o ? (2 * Math.PI * Math.sqrt(o.a ** 3 / MU)) / g / 60 : Infinity, forces: world.forces(watch), path: path(watch, s), planned: plan.some(Boolean) ? path(watch, pushed(s, plan)) : null };
}

function frame(took: number, still: boolean): Frame {
  const { n } = world, pos = new Float32Array(n * 3), vel = new Float32Array(n * 3), counts = [0, 0, 0, 0], heights = new Uint16Array(BANDS * 4), type = new Uint8Array(n), born = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!world.up[i]) continue; const k = i * 3, x = world.pos[k], y = world.pos[k + 1], z = world.pos[k + 2], b = Math.floor((Math.sqrt(x * x + y * y + z * z) - EARTH_KM) / BAND);
    pos[k] = x; pos[k + 1] = y; pos[k + 2] = z; vel[k] = world.vel[k]; vel[k + 1] = world.vel[k + 1]; vel[k + 2] = world.vel[k + 2];
    counts[world.type[i]]++; if (b >= 0 && b < BANDS) heights[b * 4 + world.type[i]]++; type[i] = world.type[i]; born[i] = world.type[i] === NEW ? (world.born[i] - start) / 1000 : -1e9;
  }
  const now = `${n} ${counts}`, fresh = still || now !== told || names.length > 0 || world.happened.length > 0; told = now; world.tick();
  const f: Frame = { t: world.t, n, pos, vel, crowd: fresh ? { type, born } : null, names, counts, heights, crashes: world.crashes, burned: world.burned, gone: world.gone, passes: world.passes, closest: world.closest, happened: world.happened, left: world.left, took, moves: world.work - moves, watch: null, still, added };
  // The path ahead takes a few milliseconds, so not every frame.
  if (watch >= 0 && (still || performance.now() - drawn > 250)) { f.watch = look(); drawn = performance.now(); }
  moves = world.work; names = []; world.happened = []; added = -1;
  return f;
}

self.onmessage = ({ data: o }: MessageEvent<Order>) => {
  if ('make' in o) {
    const { objects, leo, at } = o.make; world = new World(ROOM, at); start = at; rest = leo && readLeo(leo); const row = new Map(rest ? Array.from(rest.id, (id, i) => [id, i]) : []);
    for (const x of objects) {
      if (STATION.test(x.name)) continue; // people are aboard
      const s = stateAt(toRecord(x), at), k = row.get(x.id); if (!s || s.alt < 100) continue;
      const type = x.type === 'DEB' ? OLD : x.type === 'R/B' ? STAGE : SAT, kg = k !== undefined ? rest!.kg[k] : type === OLD ? 1 : kgOf(x.name, type === STAGE ? 'R/B' : 'PAY'), size = k !== undefined ? rest!.size[k] : type === OLD ? 0.3 : (kg / 48.5) ** (1 / 2.26);
      // How much the air really slows it, as measured by the trackers. 12.74 turns their drag term into area over mass times the drag coefficient.
      const am = x.bstar > 0 ? Math.min(2, Math.max(5e-4, (12.741621 * x.bstar) / 2.2)) : 0.005;
      put({ name: x.name, type, kg, size, am, s: [s.p.x, s.p.y, s.p.z, s.v.x, s.v.y, s.v.z] }, x.id); have.add(x.id);
    }
    return self.postMessage(frame(0, true));
  }
  if ('go' in o) { const t = performance.now(); if (o.go) world.advance(o.go); const f = frame(performance.now() - t, !o.go); return self.postMessage(f, { transfer: [f.pos.buffer, f.vel.buffer] }); }
  if ('laws' in o) Object.assign(world.laws, o.laws);
  if ('watch' in o) { watch = o.watch; plan = o.plan; drawn = 0; }
  if ('push' in o && world.up[o.push]) { const s = pushed(world.state(o.push), o.dv); for (let c = 0; c < 3; c++) world.vel[o.push * 3 + c] = s[c + 3]; drawn = 0; }
  if ('blast' in o) world.blast(o.blast);
  if ('throwAt' in o && world.up[o.throwAt]) { const i = world.throwAt(o.throwAt, { name: 'a rocket stage you threw', type: STAGE, kg: 9000, size: 10, am: 0.004 }, 9, 600); if (i >= 0) names.push([i, world.names[i], 0]); }
  if ('add' in o) {
    const { model, count, km, tilt, az } = o.add, { name, ...body } = MODELS[model], a = EARTH_KM + km, g = Math.sqrt(world.laws.gravity);
    for (let k = 0; k < count; k++) { const s = placeOf({ a, e: 0, i: (tilt * Math.PI) / 180, raan: az, argp: 0, m: (2 * Math.PI * k) / count }), i = put({ ...body, name: `Your ${name.toLowerCase()} ${++yours}`, s: [s[0], s[1], s[2], s[3] * g, s[4] * g, s[5] * g] }); if (k === 0) added = i; }
  }
  if ('rest' in o && rest) {
    // Real heights and tilts from the public catalog. Where each one is along its orbit is not public here, so that is made up.
    const r = rest, any = () => Math.random() * 2 * Math.PI;
    for (let k = 0; k < r.n && world.left > 5000; k++) { if (have.has(r.id[k]) || r.low[k] < 150) continue; have.add(r.id[k]); const a = EARTH_KM + (r.low[k] + r.high[k]) / 2; put({ name: r.names[r.name[k]], type: r.type[k], kg: r.kg[k], size: r.size[k], am: r.am[k], s: placeOf({ a, e: (r.high[k] - r.low[k]) / (2 * a), i: r.tilt[k], raan: any(), argp: any(), m: any() }) }, r.id[k]); }
  }
  if ('smash' in o) { const low: number[] = []; for (let i = 0; i < world.n; i++) if (world.up[i] && world.type[i] === SAT && Math.hypot(world.pos[i * 3], world.pos[i * 3 + 1], world.pos[i * 3 + 2]) < EARTH_KM + 2000) low.push(i); for (let k = 0; k < o.smash && low.length; k++) world.blast(low.splice(Math.floor(Math.random() * low.length), 1)[0]); }
};
