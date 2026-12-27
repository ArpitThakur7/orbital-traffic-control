import { cross, dot, unit, type State, type V3 } from './encounter.ts';
import { MU, type Piece } from './decay.ts';

/** Repeatable random numbers, so a shared link shows everyone the same breakup. */
export function dice(seed: number) {
  let s = seed >>> 0 || 1;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const normal = (mean: number, sd: number) => mean + sd * Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  const direction = (): V3 => { const z = 2 * next() - 1, a = 2 * Math.PI * next(), r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; };
  return { next, normal, direction };
}
type Dice = ReturnType<typeof dice>;

/** Joules per gram of target. NASA's model says 40 or more destroys both objects completely. */
export const SHATTER = 40;
export const energy = (targetKg: number, hitKg: number, kms: number) => (0.5 * Math.min(targetKg, hitKg) * (kms * 1000) ** 2) / (Math.max(targetKg, hitKg) * 1000);

/** NASA Standard Breakup Model (Johnson et al. 2001): how many pieces are at least this long (metres). */
export function pieceCount(targetKg: number, hitKg: number, kms: number, metres: number) {
  if (!hitKg) return 6 * Math.min(1, targetKg / 600) ** 0.75 * metres ** -1.6; // an explosion. NASA's figure is for rocket bodies of 600 kg and more; scaling it down for lighter ones is ours
  const mass = energy(targetKg, hitKg, kms) >= SHATTER ? targetKg + hitKg : Math.min(targetKg, hitKg) * kms * kms;
  return 0.1 * mass ** 0.75 * metres ** -1.71;
}

const ramp = (x: number, x0: number, x1: number, y0: number, y1: number) => (x <= x0 ? y0 : x >= x1 ? y1 : y0 + ((x - x0) / (x1 - x0)) * (y1 - y0));

/** Area over mass (m2/kg) for a piece this long, drawn from the model's measured spread. Between 8 and 11 cm the two rules are mixed. */
export function areaToMass(metres: number, body: 'PAY' | 'R/B', d: Dice) {
  const l = Math.log10(metres), big = metres > 0.11 || (metres > 0.08 && d.next() < (metres - 0.08) / 0.03);
  if (!big) return 10 ** d.normal(ramp(l, -1.75, -1.25, -0.3, -1), l <= -3.5 ? 0.2 : 0.2 + 0.1333 * (l + 3.5));
  if (body === 'R/B') return d.next() < ramp(l, -1.4, 0, 1, 0.5) ? 10 ** d.normal(ramp(l, -0.5, 0, -0.45, -0.9), 0.55) : 10 ** d.normal(-0.9, ramp(l, -1, 0.1, 0.28, 0.1));
  const light = l <= -1.95 ? 0 : l >= 0.55 ? 1 : 0.3 + 0.4 * (l + 1.2);
  return d.next() < light ? 10 ** d.normal(ramp(l, -1.1, 0, -0.6, -0.95), ramp(l, -1.3, -0.3, 0.1, 0.3)) : 10 ** d.normal(ramp(l, -0.7, -0.1, -1.2, -2), ramp(l, -0.5, -0.3, 0.5, 0.3));
}
export const area = (metres: number) => 0.556945 * metres ** 2.0047077;

/** Kick away from the parent's own path, in m/s. */
export const kick = (am: number, d: Dice, explosion = false) => 10 ** (explosion ? d.normal(0.2 * Math.log10(am) + 1.85, 0.4) : d.normal(0.9 * Math.log10(am) + 2.9, 0.4));

export interface Fragment { size: number; kg: number; am: number; dv: V3; /** 0: from the target, 1: from what hit it. */ from: 0 | 1 }
export interface Body { kg: number; type: 'PAY' | 'R/B' }

/**
 * Breaks both objects into pieces of at least `smallest` metres. Each cloud keeps its parent's share of the mass, and its average motion.
 * With nothing hitting it (0 kg), the target explodes. overlap: the share of each object that is in the other's way. NASA's model only covers full hits, so we break that share and leave the rest in one piece.
 */
export function shatter(whole1: Body, whole2: Body, kms: number, smallest: number, seed: number, overlap = 1): Fragment[] {
  const [target, hit] = [whole1, whole2].map((b) => ({ ...b, kg: b.kg * overlap })), explosion = !hit.kg, slope = explosion ? 1.6 : 1.71;
  const d = dice(seed), all: Fragment[] = [], whole = explosion || energy(target.kg, hit.kg, kms) >= SHATTER, total = pieceCount(target.kg, hit.kg, kms, smallest);
  for (const from of [0, 1] as const) {
    const body = from ? hit : target, share = whole ? body.kg / (target.kg + hit.kg) : from === (target.kg < hit.kg ? 1 : 0) ? 1 : 0, n = Math.round(total * share), part: Fragment[] = [];
    // The power law turned around: draws a length with the right odds, no longer than the parent could give.
    const longest = Math.cbrt(body.kg / 100) * 1.6 + smallest;
    for (let k = 0; k < n; k++) {
      let size = smallest * (1 - d.next()) ** (-1 / slope);
      while (size > longest) size = smallest * (1 - d.next()) ** (-1 / slope);
      const am = areaToMass(size, body.type, d), speed = kick(am, d, explosion) / 1000, way = d.direction();
      part.push({ size, am, kg: area(size) / am, dv: [way[0] * speed, way[1] * speed, way[2] * speed], from });
    }
    // The published model doesn't conserve mass. Drop the heaviest draws until the pieces fit inside their parent.
    part.sort((x, y) => x.kg - y.kg);
    let kg = part.reduce((s, f) => s + f.kg, 0);
    while (part.length && kg > body.kg) kg -= part.pop()!.kg;
    // Nor momentum: take out the cloud's average drift, so it keeps its parent's path.
    const drift = [0, 1, 2].map((c) => part.reduce((s, f) => s + f.dv[c] * f.kg, 0) / (kg || 1));
    for (const f of part) f.dv = f.dv.map((v, c) => v - drift[c]) as V3;
    // Whatever is left in one piece flies on, on almost the same path.
    const rest = [whole1, whole2][from].kg - (whole ? body.kg : kg);
    if (rest > 0.5 && (whole || share)) { const size = Math.cbrt(rest / 100) * 1.6; part.push({ size, kg: rest, am: area(size) / rest, dv: [0, 0, 0], from }); }
    for (const f of part) all.push(f); // spreading a very big cloud into push() overflows the stack in a worker
  }
  return all;
}

/** Orbit from position (km) and velocity (km/s). Null when it is not a closed orbit. */
export function orbitOf(s: ArrayLike<number>): Omit<Piece, 'am'> | null {
  const r = [s[0], s[1], s[2]], v = [s[3], s[4], s[5]], R = Math.hypot(...r), v2 = dot(v, v), a = 1 / (2 / R - v2 / MU);
  if (!(a > 0)) return null;
  const h = cross(r, v), H = Math.hypot(...h), rv = dot(r, v), ev = [0, 1, 2].map((c) => ((v2 - MU / R) * r[c] - rv * v[c]) / MU), e = Math.hypot(...ev);
  const i = Math.acos(h[2] / H), node = Math.hypot(h[0], h[1]) > 1e-9 ? unit([-h[1], h[0], 0]) : ([1, 0, 0] as V3), m90 = unit(cross(h, node)), raan = Math.atan2(node[1], node[0]);
  const argp = Math.atan2(dot(ev, m90), dot(ev, node)), E = Math.atan2(rv / Math.sqrt(MU * a), 1 - R / a);
  return { a, e, i, raan, argp, m: E - e * Math.sin(E) };
}

/** Position (km) and velocity (km/s) on an orbit. The reverse of orbitOf. */
export function placeOf(p: Omit<Piece, 'am'>): State {
  const { a, e, i, raan, argp } = p, M = p.m % (2 * Math.PI);
  let E = M + e * Math.sin(M);
  for (let k = 0; k < 8; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const b = Math.sqrt(1 - e * e), x = a * (Math.cos(E) - e), y = a * b * Math.sin(E), w = Math.sqrt(MU * a) / (a * (1 - e * Math.cos(E))), vx = -w * Math.sin(E), vy = w * b * Math.cos(E);
  const cr = Math.cos(raan), sr = Math.sin(raan), ci = Math.cos(i), si = Math.sin(i), cw = Math.cos(argp), sw = Math.sin(argp);
  const P = [cr * cw - sr * sw * ci, sr * cw + cr * sw * ci, sw * si], Q = [-cr * sw - sr * cw * ci, -sr * sw + cr * cw * ci, cw * si];
  return [x * P[0] + y * Q[0], x * P[1] + y * Q[1], x * P[2] + y * Q[2], vx * P[0] + vy * Q[0], vx * P[1] + vy * Q[1], vx * P[2] + vy * Q[2]];
}

export const crash2009 = Date.parse('2009-02-10T16:56:00Z');
const rad = Math.PI / 180;

/** State on a near-circular orbit passing over a place at a moment, heading north or south. gmst turns the Earth to that moment. */
export function passingOver(lat: number, lon: number, alt: number, incl: number, north: boolean, gmst: number): State {
  const la = lat * rad, th = lon * rad + gmst, r = 6378.137 + alt, v = Math.sqrt(MU / r), s = Math.min(1, Math.cos(incl * rad) / Math.cos(la)), n = Math.sqrt(1 - s * s) * (north ? 1 : -1);
  const up = [Math.cos(la) * Math.cos(th), Math.cos(la) * Math.sin(th), Math.sin(la)], E = [-Math.sin(th), Math.cos(th), 0], N = [-Math.sin(la) * Math.cos(th), -Math.sin(la) * Math.sin(th), Math.cos(la)];
  return [r * up[0], r * up[1], r * up[2], v * (s * E[0] + n * N[0]), v * (s * E[1] + n * N[1]), v * (s * E[2] + n * N[2])];
}

/** The real 2009 crash: 789 km above Siberia, Iridium 33 heading north and Cosmos 2251 just past its northernmost point. */
export const iridium33 = (gmst: number) => passingOver(72.5, 97.88, 788.68, 86.4, true, gmst);
export const cosmos2251 = (gmst: number) => passingOver(72.5, 97.88, 788.68, 74.04, false, gmst);

/** An object crossing the target's path at this closing speed, at the same height. Only the level part of the motion is turned. */
export function crossing(target: State, kms: number): State {
  const v = [target[3], target[4], target[5]], up = unit(target), climb = dot(v, up), side = cross(up, v), turn = 2 * Math.asin(Math.min(1, kms / (2 * Math.hypot(...side)))), c = Math.cos(turn), s = Math.sin(turn);
  const at = (k: number) => up[k] * climb + (v[k] - up[k] * climb) * c + side[k] * s;
  return [target[0], target[1], target[2], at(0), at(1), at(2)];
}
