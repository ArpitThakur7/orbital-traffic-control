import { crossing, shatter } from './breakup.ts';
import { LOG_AIR, MU, SWING, YEAR, activity } from './decay.ts';
import type { State } from './encounter.ts';
import { EARTH_KM, sunKm, type Vec } from './orbit.ts';

/**
 * The live engine. Every object is moved by the forces on it, step by step, and anything that touches breaks.
 * Each step adds a half push from the small forces, follows the Earth's main pull exactly, then adds the other half push (the Wisdom-Holman method). Units: km, km/s, seconds, kg.
 */
const J2 = 1.08262668e-3, J3 = -2.53265649e-6, J4 = -1.61962159e-6, OMEGA = 7.2921159e-5, MU_SUN = 1.32712440018e11, MU_MOON = 4902.8, AU = 149597870.7, RAD = Math.PI / 180;
/** Sunlight's push on a square metre at the Earth, in newtons, for a surface that reflects a little. */
const LIGHT = 4.56e-6 * 1.3, CD = 2.2;
/** Longest step, and how often in between we look for things that touch (seconds). */
export const STEP = 60, LOOK = 15;
/** Lower than this counts as burning up, further than this as gone for good (km). */
export const BURN = 100, AWAY = 1e6;
/** Slower than this and two objects are docked or flying together, not crashing (km/s). */
const TOGETHER = 0.01;
/** New pieces are only tested against everything else until their cloud has spread out (seconds). */
const FRESH = 6 * 3600;

/** Boxes wrap round every 64, so far-apart boxes can share a drawer. The distance check sorts that out, and neighbours in space stay neighbours in memory. */
const BOXES = 1 << 18, drawer = (x: number, y: number, z: number) => ((x & 63) << 12) | ((y & 63) << 6) | (z & 63);

export const [SAT, STAGE, OLD, NEW] = [0, 1, 2, 3];
/** Room for this many objects at once. */
export const ROOM = 60000;
/** The height chart: this many bands of this many km, for each kind of object. */
export const BANDS = 40, BAND = 50;
/** Things people can add. Widths in metres. Area over mass follows from the shape. */
export const MODELS = [{ name: 'Shoebox satellite', kg: 5, size: 0.3, am: 0.01, type: SAT }, { name: 'Internet satellite', kg: 575, size: 9, am: 0.01, type: SAT }, { name: 'Space telescope', kg: 11110, size: 13, am: 0.005, type: SAT }, { name: 'Dead rocket stage', kg: 9000, size: 10, am: 0.004, type: STAGE }] as const;

/** The laws of nature, as multiples of the real ones. big makes objects larger to hit, not heavier. */
export interface Laws { gravity: number; air: number; big: number }
export interface Item { name: string; type: number; kg: number; /** metres across */ size: number; /** m2/kg */ am: number; s: ArrayLike<number> }
export interface Happening { kind: 'crash' | 'blast' | 'burn' | 'away'; /** ms */ t: number; a: string; b: string; /** Their places in the list. b is -1 when there is only one. */ who: [number, number]; at: number[]; kms: number; pieces: number; /** Its biggest piece, or -1. */ piece: number; /** Did new debris cause it? */ chained: boolean }
export interface Forces { gravity: number; bulge: number; air: number; moon: number; sun: number; light: number }

/** Where the Moon is, in km. The Astronomical Almanac's short formula, good to about 0.3 degrees. */
export function moonKm(ms: number): Vec {
  const T = (ms / 86400e3 - 10957.5) / 36525, S = (d: number, r: number) => Math.sin((d + r * T) * RAD), C = (d: number, r: number) => Math.cos((d + r * T) * RAD);
  const lon = (218.32 + 481267.8813 * T + 6.29 * S(134.9, 477198.85) - 1.27 * S(259.2, -413335.38) + 0.66 * S(235.7, 890534.23) + 0.21 * S(269.9, 954397.7) - 0.19 * S(357.5, 35999.05) - 0.11 * S(186.6, 966404.05)) * RAD;
  const lat = (5.13 * S(93.3, 483202.03) + 0.28 * S(228.2, 960400.87) - 0.28 * S(318.3, 6003.18) - 0.17 * S(217.6, -407332.2)) * RAD;
  const r = EARTH_KM / Math.sin((0.9508 + 0.0518 * C(134.9, 477198.85) + 0.0095 * C(259.2, -413335.38) + 0.0078 * C(235.7, 890534.23) + 0.0028 * C(269.9, 954397.7)) * RAD);
  const e = (23.439291 - 0.0130042 * T) * RAD, x = Math.cos(lat) * Math.cos(lon), y = Math.cos(lat) * Math.sin(lon), z = Math.sin(lat);
  return { x: r * x, y: r * (Math.cos(e) * y - Math.sin(e) * z), z: r * (Math.sin(e) * y + Math.cos(e) * z) };
}

/** Moves one object along its path around a single point of gravity for dt seconds. Exact for any path: circle, ellipse or escape. */
export function drift(p: Float64Array, v: Float64Array, k: number, dt: number, mu: number) {
  const x = p[k], y = p[k + 1], z = p[k + 2], u = v[k], w = v[k + 1], q = v[k + 2], r = Math.sqrt(x * x + y * y + z * z), rv = x * u + y * w + z * q;
  let f = 1, g = dt, df = 0, dg = 1;
  if (mu > 0) {
    const root = Math.sqrt(mu), alpha = 2 / r - (u * u + w * w + q * q) / mu;
    if (alpha > 1e-8) {
      const a = 1 / alpha, n = root * alpha * Math.sqrt(alpha), es = rv / (root * Math.sqrt(a)), ec = 1 - r * alpha, M = (n * dt) % (2 * Math.PI);
      let E = M, s = Math.sin(E), c = Math.cos(E), slope = 1;
      for (let i = 0; i < 40; i++) { slope = 1 - ec * c + es * s; const step = Math.max(-1, Math.min(1, (E - ec * s + es * (1 - c) - M) / slope)); E -= step; s = Math.sin(E); c = Math.cos(E); if (Math.abs(step) < 1e-8) break; }
      slope = 1 - ec * c + es * s;
      f = 1 - (a / r) * (1 - c); g = M / n - (E - s) / n; df = (-root * Math.sqrt(a) * s) / (r * a * slope); dg = 1 - (1 - c) / slope;
    } else {
      const s0 = rv / root; let X = (root * dt) / r, c2 = 0.5, c3 = 1 / 6, r2 = r;
      for (let i = 0; i < 60; i++) {
        const psi = alpha * X * X;
        if (psi < -1e-4) { const h = Math.sqrt(-psi); c2 = (Math.cosh(h) - 1) / -psi; c3 = (Math.sinh(h) - h) / h ** 3; } else { c2 = 0.5 - psi / 24; c3 = 1 / 6 - psi / 120; }
        r2 = X * X * c2 + s0 * X * (1 - psi * c3) + r * (1 - psi * c2);
        const step = (X * X * X * c3 + s0 * X * X * c2 + r * X * (1 - psi * c3) - root * dt) / r2; X -= step; if (Math.abs(step) < 1e-9) break;
      }
      const psi = alpha * X * X;
      f = 1 - (X * X * c2) / r; g = dt - (X * X * X * c3) / root; df = (root / (r * r2)) * X * (psi * c3 - 1); dg = 1 - (X * X * c2) / r2;
    }
  }
  p[k] = f * x + g * u; p[k + 1] = f * y + g * w; p[k + 2] = f * z + g * q;
  v[k] = df * x + dg * u; v[k + 1] = df * y + dg * w; v[k + 2] = df * z + dg * q;
}

export class World {
  n = 0; t: number; crashes = 0; burned = 0; gone = 0; passes = 0;
  /** The nearest miss so far between two objects that were not flying together. */
  closest: { km: number; a: string; b: string } | null = null;
  laws: Laws = { gravity: 1, air: 1, big: 1 };
  happened: Happening[] = [];
  /** Object steps worked out so far. */
  work = 0;
  readonly pos: Float64Array; readonly vel: Float64Array; readonly kg: Float32Array; readonly size: Float32Array; readonly am: Float32Array; readonly type: Uint8Array; readonly up: Uint8Array; readonly born: Float64Array; readonly names: string[] = [];
  /** A thrown object steers itself to what it was thrown at. */
  chase: { i: number; target: number; at: number; kms: number } | null = null;
  private was: Float64Array; private vWas: Float64Array; private spot: Float64Array; private box1: Int32Array; private who: Int32Array; private near: Float64Array; private first?: Int32Array; private seed = 1; private freed: { i: number; age: number }[] = []; private age = 0;

  readonly room: number;
  constructor(room: number, start: number) {
    this.room = room;
    const f3 = () => new Float64Array(room * 3), f1 = () => new Float32Array(room);
    this.t = start; this.pos = f3(); this.vel = f3(); this.was = f3(); this.vWas = f3(); this.spot = f3(); this.kg = f1(); this.size = f1(); this.am = f1(); this.type = new Uint8Array(room); this.up = new Uint8Array(room); this.born = new Float64Array(room); this.box1 = new Int32Array(room); this.who = new Int32Array(room); this.near = f3();
  }

  /** Call once per frame that is drawn. A place in the list is used again only after two frames, so no dot jumps from an old object to a new one. */
  tick() { this.age++; }
  get left() { return this.room - this.n + this.freed.length; }

  add(o: Item, born = -Infinity) {
    const i = this.freed.length && this.freed[0].age < this.age - 2 ? this.freed.shift()!.i : this.n < this.room ? this.n++ : -1; if (i < 0) return -1;
    for (let c = 0; c < 3; c++) { this.pos[i * 3 + c] = this.was[i * 3 + c] = o.s[c]; this.vel[i * 3 + c] = this.vWas[i * 3 + c] = o.s[c + 3]; }
    this.kg[i] = o.kg; this.size[i] = o.size; this.am[i] = o.am; this.type[i] = o.type; this.up[i] = 1; this.born[i] = born; this.names[i] = o.name;
    return i;
  }
  take(i: number) { if (!this.up[i]) return; this.up[i] = 0; this.freed.push({ i, age: this.age }); }
  state(i: number) { return [this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2], this.vel[i * 3], this.vel[i * 3 + 1], this.vel[i * 3 + 2]]; }

  /** Adds the push of every force but the Earth's main pull, over dt seconds. With `tell`, reports the forces on one object instead (m/s2). */
  private push(dt: number, tell?: number): Forces | undefined {
    const { pos, vel, up, am, laws } = this, mu = MU * laws.gravity, s = sunKm(this.t), m = moonKm(this.t), S2 = s.x * s.x + s.y * s.y + s.z * s.z, M2 = m.x * m.x + m.y * m.y + m.z * m.z, sR = Math.sqrt(S2), s3 = MU_SUN / (S2 * sR), m3 = MU_MOON / (M2 * Math.sqrt(M2)), ux = s.x / sR, uy = s.y / sR, uz = s.z / sR;
    const j2 = -1.5 * J2 * mu * EARTH_KM ** 2, j3 = -2.5 * J3 * mu * EARTH_KM ** 3, j4 = 1.875 * J4 * mu * EARTH_KM ** 4, sunny = activity(1970 + this.t / (YEAR * 1000)), light = (LIGHT / 1000) * (AU / sR) ** 2, thick = 0.5 * CD * 1000 * laws.air;
    for (let i = tell ?? 0, end = tell === undefined ? this.n : tell + 1; i < end; i++) {
      if (!up[i]) continue;
      const k = i * 3, x = pos[k], y = pos[k + 1], z = pos[k + 2], r2 = x * x + y * y + z * z, r = Math.sqrt(r2), r5 = 1 / (r2 * r2 * r), r7 = r5 / r2, zz = (z * z) / r2;
      // The Earth's bulge and pear shape.
      const flat = j2 * r5 * (1 - 5 * zz) + j3 * r7 * z * (3 - 7 * zz) + j4 * r7 * (1 - 14 * zz + 21 * zz * zz);
      const bx = flat * x, by = flat * y, bz = j2 * r5 * z * (3 - 5 * zz) + j3 * r5 * (6 * zz - 7 * zz * zz - 0.6) + j4 * r7 * z * (5 - (70 / 3) * zz + 21 * zz * zz);
      // The Sun and the Moon pull the object and the Earth. Only the difference counts.
      let dx = s.x - x, dy = s.y - y, dz = s.z - z, d2 = dx * dx + dy * dy + dz * dz, d3 = MU_SUN / (d2 * Math.sqrt(d2));
      const sx = dx * d3 - s.x * s3, sy = dy * d3 - s.y * s3, sz = dz * d3 - s.z * s3;
      dx = m.x - x; dy = m.y - y; dz = m.z - z; d2 = dx * dx + dy * dy + dz * dz; d3 = MU_MOON / (d2 * Math.sqrt(d2));
      const mx = dx * d3 - m.x * m3, my = dy * d3 - m.y * m3, mz = dz * d3 - m.z * m3;
      // Sunlight, unless the Earth is in the way.
      const along = x * ux + y * uy + z * uz, lit = along > 0 || r2 - along * along > EARTH_KM * EARTH_KM ? light * am[i] : 0;
      // Air, which turns with the Earth. Slowed as a share of the speed, so thick air can stop an object but never throw it backwards.
      const h = r - EARTH_KM; let slow = 0, wx = 0, wy = 0, wz = 0;
      if (h < 1999 && thick) { const j = h > 0 ? h | 0 : 0, rho = Math.exp(LOG_AIR[j] + (LOG_AIR[j + 1] - LOG_AIR[j]) * Math.max(0, h - j) + SWING[j] * sunny); wx = vel[k] + OMEGA * y; wy = vel[k + 1] - OMEGA * x; wz = vel[k + 2]; slow = thick * rho * am[i] * Math.sqrt(wx * wx + wy * wy + wz * wz); }
      if (tell !== undefined) { const len = (a: number, b: number, c: number) => Math.hypot(a, b, c) * 1000; return { gravity: (mu / r2) * 1000, bulge: len(bx, by, bz), air: slow * len(wx, wy, wz), moon: len(mx, my, mz), sun: len(sx, sy, sz), light: lit * 1000 }; }
      const hold = slow * dt, drag = hold / (1 + Math.abs(hold));
      vel[k] += (bx + sx + mx - lit * ux) * dt - drag * wx; vel[k + 1] += (by + sy + my - lit * uy) * dt - drag * wy; vel[k + 2] += (bz + sz + mz - lit * uz) * dt - drag * wz;
    }
  }
  forces(i: number) { return this.push(0, i)!; }

  /** Runs the world on by this many seconds. Can also run a world backwards, without crashes. */
  advance(seconds: number, crashes = true) {
    const steps = Math.ceil(Math.abs(seconds) / STEP * Math.sqrt(Math.max(1, this.laws.gravity)) - 1e-9), dt = seconds / steps, mu = MU * this.laws.gravity;
    for (let s = 0; s < steps; s++) {
      this.aim();
      this.push(dt / 2);
      this.was.set(this.pos.subarray(0, this.n * 3)); this.vWas.set(this.vel.subarray(0, this.n * 3));
      for (let i = 0; i < this.n; i++) if (this.up[i]) drift(this.pos, this.vel, i * 3, dt, mu);
      const hits = crashes && this.n > 1 ? this.touch(dt) : [], from = this.t; this.t += dt * 1000;
      this.push(dt / 2); this.work += this.n;
      for (const h of hits) this.crash(h.i, h.j, from, h.at, dt);
      this.clear();
    }
  }

  /** Points the thrown object so that it meets its target on time. */
  private aim() {
    const c = this.chase; if (!c) return;
    const left = (c.at - this.t) / 1000; if (left <= 0 || !this.up[c.i] || !this.up[c.target]) { this.chase = null; return; }
    const s = meet(this, c.target, left, c.kms), k = c.i * 3; for (let a = 0; a < 3; a++) { this.pos[k + a] = s[a]; this.vel[k + a] = s[a + 3]; }
  }

  /** Finds every pair that touches during the last step. Looks every few seconds, sorts everything into boxes, and works out the nearest point of each pair in neighbouring boxes. */
  private touch(dt: number) {
    const { was, vWas, pos, vel, up, spot, box1, near, who, size, born, n, laws, chase } = this, looks = Math.max(1, Math.ceil(dt / LOOK)), tau = dt / looks, half = tau / 2, hits: { i: number; j: number; at: number }[] = [];
    const first = (this.first ??= new Int32Array(BOXES + 1)); let widest = 0; for (let i = 0; i < n; i++) if (up[i] && size[i] > widest) widest = size[i];
    // Nothing in orbit closes faster than about 18 km/s, so a pair that touches is within reach of each other at the nearest look. Boxes are twice that wide, so only 8 need searching.
    const reachable = Math.max(10, 18 * half + (widest / 1000) * laws.big + 1), box = 2 * reachable, far2 = reachable * reachable, old = this.t - FRESH * 1000;
    for (let l = 0; l < looks; l++) {
      const at = (l + 0.5) * tau, u = at / dt, u2 = u * u, u3 = u2 * u, a = 2 * u3 - 3 * u2 + 1, b = (u3 - 2 * u2 + u) * dt, c = 3 * u2 - 2 * u3, d = (u3 - u2) * dt, a1 = (6 * u2 - 6 * u) / dt, b1 = 3 * u2 - 4 * u + 1, d1 = 3 * u2 - 2 * u;
      const speed = (i: number) => a1 * (was[i] - pos[i]) + b1 * vWas[i] + d1 * vel[i];
      const seek = (i: number, after: number) => {
        const k = i * 3, x = spot[k], y = spot[k + 1], z = spot[k + 2], X = Math.round(x / box) - 1, Y = Math.round(y / box) - 1, Z = Math.round(z / box) - 1;
        for (let e = 0; e < 8; e++) {
          const h = drawer(X + (e >> 2), Y + ((e >> 1) & 1), Z + (e & 1));
          for (let o = Math.max(first[h], after + 1), end = first[h + 1]; o < end; o++) {
            const dx = near[o * 3] - x, dy = near[o * 3 + 1] - y, dz = near[o * 3 + 2] - z, d2 = dx * dx + dy * dy + dz * dz; if (d2 > far2) continue;
            const j = who[o], q = j * 3, rx = speed(q) - speed(k), ry = speed(q + 1) - speed(k + 1), rz = speed(q + 2) - speed(k + 2), v2 = rx * rx + ry * ry + rz * rz, dot = dx * rx + dy * ry + dz * rz; if (v2 < TOGETHER * TOGETHER) continue;
            const thrown = chase !== null && (chase.i === i || chase.i === j) && (chase.target === i || chase.target === j), reach = thrown ? 0.1 : ((size[i] + size[j]) / 2000) * laws.big, raw = -dot / v2, when = Math.max(-half, Math.min(half, raw)), miss = Math.sqrt(Math.max(0, d2 + 2 * dot * when + v2 * when * when));
            if (miss <= reach) hits.push({ i, j, at: at + when });
            else if (miss < 1 && when === raw) { this.passes++; if (!this.closest || miss < this.closest.km) this.closest = { km: miss, a: this.names[i], b: this.names[j] }; }
          }
        }
      };
      // Lay the older objects out box by box.
      first.fill(0); let m = 0;
      for (let i = 0; i < n; i++) {
        if (!up[i]) continue; const k = i * 3;
        for (let q = k; q < k + 3; q++) spot[q] = a * was[q] + b * vWas[q] + c * pos[q] + d * vel[q];
        if (born[i] <= old) { first[(box1[i] = drawer(Math.floor(spot[k] / box), Math.floor(spot[k + 1] / box), Math.floor(spot[k + 2] / box)))]++; m++; }
      }
      for (let h = 0, sum = 0; h <= BOXES; h++) first[h] = sum += first[h];
      for (let i = 0; i < n; i++) if (up[i] && born[i] <= old) { const o = --first[box1[i]], k = i * 3; who[o] = i; near[o * 3] = spot[k]; near[o * 3 + 1] = spot[k + 1]; near[o * 3 + 2] = spot[k + 2]; }
      // Each older object is tested against those after it, so each pair is met once. Fresh pieces are tested against all the older ones.
      for (let o = 0; o < m; o++) seek(who[o], o);
      for (let i = 0; i < n; i++) if (up[i] && born[i] > old) seek(i, -1);
    }
    return hits.sort((p, q) => p.at - q.at);
  }

  private body(i: number) { return { kg: this.kg[i], type: this.type[i] === STAGE ? ('R/B' as const) : ('PAY' as const) }; }

  /** Two objects meet `at` seconds into a step of dt seconds. Both break up by NASA's model, and the pieces fly on for the rest of the step. */
  private crash(i: number, j: number, from: number, at: number, dt: number) {
    if (!this.up[i] || !this.up[j]) return;
    const [a, b] = this.kg[i] >= this.kg[j] ? [i, j] : [j, i], s = [a, b].map((k) => { const p = this.was.slice(k * 3, k * 3 + 3), v = this.vWas.slice(k * 3, k * 3 + 3); drift(p, v, 0, at, MU * this.laws.gravity); return [...p, ...v]; }), kms = Math.hypot(s[0][3] - s[1][3], s[0][4] - s[1][4], s[0][5] - s[1][5]);
    this.crashes++; this.scatter(a, b, s, kms, from + at * 1000, dt - at, this.type[a] === NEW || this.type[b] === NEW);
  }

  /** Blows one object up where it is. */
  blast(i: number) { if (this.up[i]) this.scatter(i, -1, [this.state(i)], 0, this.t, 0, false); }

  private scatter(a: number, b: number, s: number[][], kms: number, t: number, rest: number, chained: boolean) {
    const pieces = shatter(this.body(a), b < 0 ? { kg: 0, type: 'PAY' } : this.body(b), kms, 0.1, this.seed++), names = [this.names[a], b < 0 ? '' : this.names[b]], total = pieces.length;
    this.take(a); if (b >= 0) this.take(b);
    // shortcut: when the list fills up, only the biggest pieces of each crash get a place. Raise the room if long chains matter more than speed.
    const most = Math.max(20, Math.floor(this.left / 15)); if (total > most) pieces.sort((p, q) => q.size - p.size).length = most;
    let piece = -1, biggest = 0;
    for (const f of pieces) {
      const o = s[f.from], p = Float64Array.from(o.slice(0, 3)), v = Float64Array.from([o[3] + f.dv[0], o[4] + f.dv[1], o[5] + f.dv[2]]); drift(p, v, 0, rest, MU * this.laws.gravity);
      const i = this.add({ name: `a piece of ${names[f.from].replace(/^a piece of /, '')}`, type: NEW, kg: f.kg, size: f.size, am: f.am, s: [...p, ...v] }, t); if (f.kg > biggest && i >= 0) { biggest = f.kg; piece = i; }
    }
    this.happened.push({ kind: b < 0 ? 'blast' : 'crash', t, a: names[0], b: names[1], who: [a, b], at: s[0].slice(0, 3), kms, pieces: total, piece, chained });
  }

  /** Takes out what has burned up or left for good. */
  private clear() {
    for (let i = 0; i < this.n; i++) {
      if (!this.up[i]) continue;
      const k = i * 3, r = Math.hypot(this.pos[k], this.pos[k + 1], this.pos[k + 2]); if (r > EARTH_KM + BURN && r < AWAY) continue;
      const burn = r < AWAY; if (burn) this.burned++; else this.gone++; this.take(i);
      if (this.type[i] < OLD) this.happened.push({ kind: burn ? 'burn' : 'away', t: this.t, a: this.names[i], b: '', who: [i, -1], at: this.state(i).slice(0, 3), kms: Math.hypot(this.vel[k], this.vel[k + 1], this.vel[k + 2]), pieces: 0, piece: -1, chained: false });
    }
  }

  /** Throws something at an object from nearby, to hit it after this many seconds. */
  throwAt(target: number, o: Omit<Item, 's'>, kms: number, seconds: number) {
    const i = this.add({ ...o, s: meet(this, target, seconds, kms) }); if (i >= 0) this.chase = { i, target, at: this.t + seconds * 1000, kms }; return i;
  }
}

/** A copy of one object in an empty world with the same laws. */
export function alone(w: World, i: number, s: ArrayLike<number> = w.state(i)) { const o = new World(1, w.t); o.laws = { ...w.laws }; o.add({ name: '', type: w.type[i], kg: w.kg[i], size: w.size[i], am: w.am[i], s }); return o; }

/** Where something has to be now to cross an object's path after this many seconds, at this closing speed. */
function meet(w: World, target: number, seconds: number, kms: number) { const o = alone(w, target); o.advance(seconds, false); const back = alone(w, target, crossing(o.state(0) as State, kms)); back.t = o.t; back.advance(-seconds, false); return back.state(0); }
