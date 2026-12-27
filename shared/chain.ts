import { dice, energy, orbitOf, placeOf, shatter, SHATTER, type Body } from './breakup.ts';
import { DAY, MU, YEAR, sink } from './decay.ts';
import type { Leo } from './leo.ts';
import { EARTH_KM } from './orbit.ts';

/** What people do from today on. */
export interface Plan {
  years: number;
  /** Replace every satellite that retires or is lost, so fleets stay the size they are now. */ launches: boolean;
  /** Share of possible hits a working satellite steers clear of. */ dodge: number;
  /** Share of satellites brought down when they retire. */ tidy: number;
  /** Dead objects removed each year, the riskiest first. */ remove: number;
  /** Satellites destroyed on purpose in the first month. */ strikes: number;
  /** Every satellite stops answering on day one. */ silent: boolean;
  /** Catalog number of an object that breaks up on day one, or 0. */ first: number;
}

export const SHELL = 25, SHELLS = 80, TOP = SHELL * SHELLS;
/**
 * Liou's Cube method: at random moments, two things in the same cube may hit, with the odds of gas molecules in a box.
 * 20 km sides and 20 day steps keep the odds of even the two biggest rocket stages below 1 a step. With 10 km they pass it, and hits go missing.
 */
const CUBE = 20, STEP = 20, DRAG_EVERY = 5, HASH = 1 << 18, PIECES = 700, CROWD = 40000;

export const BURNED = -1;

export interface Crash { day: number; alt: number; kms: number; /** Both broke up completely. */ whole: boolean; /** Pieces of 10 cm and more. */ pieces: number; /** Places in the record. -1: hit on purpose. */ a: number; b: number; at: [number, number, number] }

/** Every object that was ever up during a run, in the order they appeared. */
export interface Record_ {
  n: number; born: Float32Array; gone: Float32Array; /** Day it stopped steering and began to sink. */ loose: Float32Array;
  low: Float32Array; high: Float32Array; /** When it left, or at the end of the run if it is still up. endLow is BURNED when the air took it. */ endLow: Float32Array; endHigh: Float32Array;
  tilt: Float32Array; node: Float32Array; argp: Float32Array; m: Float32Array; kg: Float32Array; size: Float32Array; am: Float32Array;
  /** 0 satellite, 1 rocket body, 2 debris already there, 3 debris made in this run. */ type: Uint8Array; /** How many pieces it stands for. */ weight: Float32Array; /** Place in today's list, or -1. */ who: Int32Array; /** The crash it came from, or -1. */ crash: Int32Array;
}
export interface Run {
  record: Record_; crashes: Crash[];
  /** By year from 0: working satellites, dead satellites and rocket bodies, debris already there, debris made in this run. Things that only dip into low orbit count for the time they spend there. */ counts: Float32Array[];
  /** Objects that can't steer, per cubic km, by year and 25 km shell. */ density: Float32Array;
}

const volume = (s: number) => { const lo = EARTH_KM + s * SHELL; return (4 / 3) * Math.PI * ((lo + SHELL) ** 3 - lo ** 3); };
const TAU = 2 * Math.PI;
/** Directions to draw from, 2.7 km apart in low orbit. A table is several times faster than working out each sine. */
const WAYS = 1 << 14, ANY = WAYS - 1, QUARTER = WAYS / 4, SIN = Float64Array.from({ length: WAYS }, (_, k) => Math.sin((k / WAYS) * TAU));

/** Plays out one possible future. Hits are drawn at random with the right odds, so each seed gives a different one. */
export function chain(start: Leo, plan: Plan, seed: number, tell?: (year: number, up: number, crashes: number) => void): Run {
  let cap = start.n + 60000; const grow = <T extends Float32Array | Float64Array | Uint8Array | Int32Array>(x: T): T => { const y = new (x.constructor as new (n: number) => T)(cap); y.set(x as never); return y; };
  const f32 = () => new Float32Array(cap), r: Record_ = { n: 0, born: f32(), gone: f32(), loose: f32(), low: f32(), high: f32(), endLow: f32(), endHigh: f32(), tilt: f32(), node: f32(), argp: f32(), m: f32(), kg: f32(), size: f32(), am: f32(), type: new Uint8Array(cap), weight: f32(), who: new Int32Array(cap), crash: new Int32Array(cap) };
  let A = new Float64Array(cap), E = new Float64Array(cap), cosI = f32(), sinI = f32(), works = new Uint8Array(cap), retire = f32(), live = new Int32Array(cap), up = 0;
  // Where each one is in this step's draw.
  let M = f32(), U = f32(), N = f32(), next = new Int32Array(cap), cube = new Int32Array(cap * 3);
  const d = dice(seed), rnd = d.next, head = new Int32Array(HASH), crashes: Crash[] = [], startYear = 1970 + start.at / 1000 / YEAR, days = plan.years * 365.25, dodge = 1 - plan.dodge;
  const counts = Array.from({ length: 4 }, () => new Float32Array(plan.years + 1)), density = new Float32Array((plan.years + 1) * SHELLS), life = (i: number) => (r.high[i] < 700 ? 5 : 8) * 365.25;

  const add = (now: number, a: number, e: number, tilt: number, type: number, kg: number, size: number, am: number, weight = 1, who = -1, crash = -1, node = rnd() * TAU, argp = rnd() * TAU, m = rnd() * TAU) => {
    if (r.n === cap) { cap = Math.round(cap * 1.5); for (const k of Object.keys(r) as (keyof Record_)[]) if (k !== 'n') (r[k] as Float32Array) = grow(r[k] as Float32Array); [A, E] = [A, E].map(grow); [cosI, sinI, retire, M, U, N] = [cosI, sinI, retire, M, U, N].map(grow); works = grow(works); live = grow(live); next = grow(next); const c = new Int32Array(cap * 3); c.set(cube); cube = c; }
    const i = r.n++; A[i] = a; E[i] = e; cosI[i] = Math.cos(tilt); sinI[i] = Math.sin(tilt); works[i] = 0; live[up++] = i;
    r.born[i] = r.loose[i] = now; r.gone[i] = Infinity; r.low[i] = a * (1 - e) - EARTH_KM; r.high[i] = a * (1 + e) - EARTH_KM; r.tilt[i] = tilt; r.node[i] = node; r.argp[i] = argp; r.m[i] = m; r.kg[i] = kg; r.size[i] = size; r.am[i] = am; r.type[i] = type; r.weight[i] = weight; r.who[i] = who; r.crash[i] = crash;
    return i;
  };
  const operate = (i: number, until: number) => { works[i] = 1; r.loose[i] = Infinity; retire[i] = until; };
  /** A new satellite in the same orbit. */
  const replace = (i: number, now: number) => operate(add(now, A[i], E[i], r.tilt[i], 0, r.kg[i], r.size[i], r.am[i], 1, r.who[i]), now + life(i));
  const leave = (i: number) => { r.endLow[i] = A[i] * (1 - E[i]) - EARTH_KM; r.endHigh[i] = A[i] * (1 + E[i]) - EARTH_KM; };
  const lose = (i: number, now: number) => { if (r.weight[i] > 1.5) { r.weight[i]--; return; } r.gone[i] = now; leave(i); if (works[i] && plan.launches) replace(i, now); };

  /** Breaks two objects, or one and something thrown at it. */
  const smash = (now: number, i: number, j: number, m = rnd() * TAU, node = rnd() * TAU, argp = rnd() * TAU, second?: { m: number; node: number; argp: number }) => {
    const s1 = placeOf({ a: A[i], e: E[i], i: r.tilt[i], raan: node, argp, m }), s2 = second ? placeOf({ a: A[j], e: E[j], i: r.tilt[j], raan: second.node, argp: second.argp, m: second.m }) : s1, kms = second ? Math.hypot(s1[3] - s2[3], s1[4] - s2[4], s1[5] - s2[5]) : 9;
    const body = (k: number): Body => ({ kg: r.kg[k], type: r.type[k] === 1 ? 'R/B' : 'PAY' }), hit: Body = second ? body(j) : { kg: Math.max(20, r.kg[i] * 0.03), type: 'PAY' }, whole = energy(r.kg[i], hit.kg, kms) >= SHATTER;
    const all = shatter(body(i), hit, kms, 0.1, Math.floor(rnd() * 4294967296)).filter((f) => second || !f.from), made = all.filter((f) => f.size >= 0.1), few = Math.max(60, PIECES * (1 - up / CROWD)), stride = Math.max(1, made.length / few), c = crashes.length;
    const alt = Math.hypot(s1[0], s1[1], s1[2]) - EARTH_KM; let k = 0;
    crashes.push({ day: Math.min(now, days), alt, kms, whole, pieces: made.length, a: i, b: second ? j : -1, at: [s1[0], s1[1], s1[2]] });
    lose(i, now); if (second) lose(j, now);
    for (const f of made) {
      const rest = !f.dv[0] && !f.dv[1] && !f.dv[2], from = f.from ? j : i; // the bulk of a satellite that was only chipped
      if (!rest && k++ % stride >= 1) continue;
      const s = f.from ? s2 : s1, o = orbitOf([s[0], s[1], s[2], s[3] + f.dv[0], s[4] + f.dv[1], s[5] + f.dv[2]]); if (!o || o.e > 0.9 || o.a * (1 - o.e) - EARTH_KM < 130) continue;
      add(now, o.a, o.e, o.i, rest ? r.type[from] : 3, f.kg, f.size, f.am, rest ? 1 : stride, rest ? r.who[from] : -1, c, o.raan, o.argp, o.m);
    }
  };

  for (let i = 0; i < start.n; i++) { const p = EARTH_KM + start.low[i], q = EARTH_KM + start.high[i], k = add(0, (p + q) / 2, (q - p) / (p + q), start.tilt[i], start.type[i], start.kg[i], start.size[i], start.am[i], 1, i); if (start.works[i] && !plan.silent) operate(k, rnd() * life(k)); }
  if (plan.first) { const i = start.id.indexOf(plan.first); if (i >= 0) smash(0, i, -1); }
  const targets = plan.strikes ? Array.from({ length: start.n }, (_, i) => i).filter((i) => start.works[i] && start.low[i] > 500 && start.high[i] < 1300 && start.kg[i] > 100) : [];
  const strikes = Array.from({ length: Math.min(plan.strikes, targets.length) }, (_, k) => ({ day: ((k + 0.5) / plan.strikes) * 30, i: targets.splice(Math.floor(rnd() * targets.length), 1)[0] }));

  const seen = new Float64Array(4), shells = new Float64Array(SHELLS), orbit = { a: 0, e: 0 }, K = Math.ceil(days / STEP); let year = 0, draws = 0, cleared = 0;
  const close = () => { for (let c = 0; c < 4; c++) { counts[c][year] = seen[c] / draws; seen[c] = 0; } for (let s = 0; s < SHELLS; s++) { density[year * SHELLS + s] = shells[s] / draws / volume(s); shells[s] = 0; } draws = 0; };
  for (let k = 0; k <= K; k++) {
    const now = k * STEP;
    while (strikes.length && strikes[0].day <= now) { const s = strikes.shift()!; if (r.gone[s.i] === Infinity) smash(now, s.i, -1); }
    if (k % DRAG_EVERY === 0 && k) {
      for (let q = up - 1; q >= 0; q--) {
        const i = live[q];
        if (works[i]) {
          if (retire[i] > now) continue;
          if (rnd() < plan.tidy) { if (plan.launches) retire[i] = now + life(i); else { r.gone[i] = now; works[i] = 0; leave(i); } } else { works[i] = 0; r.loose[i] = now; if (plan.launches) replace(i, now); }
          continue;
        }
        const from = Math.max(r.born[i], r.loose[i], now - STEP * DRAG_EVERY); if (r.gone[i] < Infinity || from >= now) continue;
        orbit.a = A[i]; orbit.e = E[i]; const end = sink(orbit, cosI[i], r.am[i], from * DAY, now * DAY, startYear); A[i] = orbit.a; E[i] = orbit.e;
        if (end < Infinity) { r.gone[i] = end / DAY; r.endLow[i] = BURNED; }
      }
      const due = Math.floor((now / 365.25) * plan.remove) - cleared;
      if (due > 0) { // the most mass in the most crowded place goes first
        const at = Math.max(0, year - 1) * SHELLS, risk = (i: number) => (r.gone[i] < Infinity || works[i] || r.type[i] > 1 ? 0 : r.kg[i] * r.size[i] ** 2 * density[at + Math.min(SHELLS - 1, Math.max(0, Math.floor((A[i] - EARTH_KM) / SHELL)))]);
        for (const { i } of Array.from(live.subarray(0, up), (i) => ({ i, x: risk(i) })).filter((o) => o.x > 0).sort((x, y) => y.x - x.x).slice(0, due)) { r.gone[i] = now; leave(i); }
        cleared += due;
      }
      let w = 0; for (let q = 0; q < up; q++) if (r.gone[live[q]] === Infinity) live[w++] = live[q]; up = w;
    }
    // One random moment: everyone somewhere on their orbit, with the planes turned at random too, as they are over the years.
    head.fill(-1); const crowd = up; draws++;
    for (let q = 0; q < crowd; q++) {
      const i = live[q]; if (r.gone[i] < Infinity) continue;
      const a = A[i], e = E[i], both = Math.floor(rnd() * WAYS * WAYS), u = both & ANY, n = both >>> 14, mk = Math.floor(rnd() * WAYS), m = (mk / WAYS) * TAU, c = SIN[(mk + QUARTER) & ANY];
      if (a * (1 - e * c) > EARTH_KM + TOP) continue; // it is at least this far out
      let R; if (e < 0.05) { R = a * (1 - e * c + e * e * (1 - c * c)); } else { let x = m + e * Math.sin(m); for (let t = 0; t < 5; t++) x -= (x - e * Math.sin(x) - m) / (1 - e * Math.cos(x)); R = a * (1 - e * Math.cos(x)); }
      const s = Math.floor((R - EARTH_KM) / SHELL); if (s >= SHELLS) continue;
      M[i] = m; U[i] = (u / WAYS) * TAU; N[i] = (n / WAYS) * TAU; const w = r.weight[i]; if (s >= 0 && !works[i]) shells[s] += w; seen[works[i] ? 0 : r.type[i] < 2 ? 1 : r.type[i]] += w;
      const cu = SIN[(u + QUARTER) & ANY], su = SIN[u], cn = SIN[(n + QUARTER) & ANY], sn = SIN[n], x = Math.floor((R * (cn * cu - sn * su * cosI[i])) / CUBE), y = Math.floor((R * (sn * cu + cn * su * cosI[i])) / CUBE), z = Math.floor((R * su * sinI[i]) / CUBE);
      const h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (HASH - 1); cube[i * 3] = x; cube[i * 3 + 1] = y; cube[i * 3 + 2] = z;
      for (let j = head[h]; j >= 0; j = next[j]) {
        if (cube[j * 3] !== x || cube[j * 3 + 1] !== y || cube[j * 3 + 2] !== z || r.gone[j] < Infinity || (works[i] && works[j])) continue;
        const reach = (r.size[i] + r.size[j]) / 2000, most = ((16 * Math.PI * reach * reach * STEP * DAY) / CUBE ** 3) * w * r.weight[j] * (works[i] || works[j] ? dodge : 1), luck = rnd(); if (luck > most) continue; // 16 km/s is as fast as anything can meet
        const at = (o: number) => { const ec = E[o]; let x = M[o] + ec * Math.sin(M[o]); for (let t = 0; t < 6; t++) x -= (x - ec * Math.sin(x) - M[o]) / (1 - ec * Math.cos(x)); return { m: M[o], node: N[o], argp: U[o] - 2 * Math.atan2(Math.sqrt(1 + ec) * Math.sin(x / 2), Math.sqrt(1 - ec) * Math.cos(x / 2)) }; };
        const p = at(i), q2 = at(j), v1 = placeOf({ a, e, i: r.tilt[i], raan: p.node, argp: p.argp, m: p.m }), v2 = placeOf({ a: A[j], e: E[j], i: r.tilt[j], raan: q2.node, argp: q2.argp, m: q2.m });
        if (luck > (most * Math.hypot(v1[3] - v2[3], v1[4] - v2[4], v1[5] - v2[5])) / 16) continue;
        const [big, small, pb, ps] = r.kg[i] >= r.kg[j] ? [i, j, p, q2] : [j, i, q2, p]; smash(now, big, small, pb.m, pb.node, pb.argp, ps);
        break;
      }
      if (r.gone[i] === Infinity) { next[i] = head[h]; head[h] = i; }
    }
    if (Math.floor((now + STEP) / 365.25) > year || k === K) { if (year <= plan.years) close(); tell?.(year, up, crashes.length); year++; }
  }
  for (let q = 0; q < up; q++) leave(live[q]);
  for (const k of Object.keys(r) as (keyof Record_)[]) if (k !== 'n') (r[k] as Float32Array) = (r[k] as Float32Array).slice(0, r.n);
  return { record: r, crashes, counts, density };
}

/** Odds that a satellite of 10 m2 staying this many years at this height is hit by something 10 cm or bigger, if it doesn't steer. */
export const hitOdds = (perKm3: number, years: number) => 1 - Math.exp(-perKm3 * 10e-6 * 10 * years * YEAR);
export const pace = (a: number) => Math.sqrt(MU / a ** 3);
