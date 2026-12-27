import { BulkPropagator, EciBaseCalculator, createSingleThreadRuntime, type SatRec } from 'satellite.js';
import { EARTH_KM } from '../shared/orbit.ts';
import { LIMIT_KM, closest, state } from '../shared/encounter.ts';

/** Indices of the two objects, time (ms), miss distance (km), relative speed (km/s), height (km). */
export type Hit = [a: number, b: number, t: number, d: number, v: number, alt: number];

const VMAX = 18; // km/s: a high-ellipse object at its lowest point meeting a retrograde low orbit head-on
const PAD = 0.5; // km: covers the curve that the straight-line test ignores
const STEP = 10e3, BATCH = 60;

/**
 * Every approach under 5 km in [from, to). Each step sorts all objects into a 3D grid whose cells are as wide as the
 * furthest apart two objects can be and still meet within half a step, so only neighbouring cells need checking.
 */
export async function screen(recs: SatRec[], from: number, to: number): Promise<Hit[]> {
  const n = recs.length, steps = Math.ceil((to - from) / STEP), half = STEP / 2000, R = LIMIT_KM + PAD + VMAX * half, R2 = R * R, near2 = (LIMIT_KM + PAD) ** 2;
  const prop = new BulkPropagator({ runtime: await createSingleThreadRuntime(), calculators: [new EciBaseCalculator()], satRecsCount: n, datesCount: BATCH });
  prop.setSatRecs(recs);
  const M = 1 << 17, NONE = 1 << 30, head = new Int32Array(M), next = new Int32Array(n), cx = new Int32Array(n), cy = new Int32Array(n), cz = new Int32Array(n);
  const hash = (x: number, y: number, z: number) => ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & (M - 1);
  // Half of the 27 neighbouring cells, so each pair is met once. The own cell comes first.
  const near: number[][] = [[0, 0, 0]];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x > 0 || (x === 0 && (y > 0 || (y === 0 && z > 0)))) near.push([x, y, z]);
  const hits: Hit[] = [];
  for (let k = 0; k < steps; k += BATCH) {
    prop.setDates(Array.from({ length: BATCH }, (_, j) => new Date(from + (k + j + 0.5) * STEP)));
    prop.run();
    const { position: P, velocity: V, error: E } = prop.getRawOutput().eci;
    for (let j = 0; j < BATCH && k + j < steps; j++) {
      head.fill(-1);
      for (let i = 0; i < n; i++) {
        const o = (i * BATCH + j) * 3;
        if (E[i * BATCH + j] !== 0 || !(Math.abs(P[o]) < 1e6)) { cx[i] = NONE; continue; }
        cx[i] = Math.floor(P[o] / R); cy[i] = Math.floor(P[o + 1] / R); cz[i] = Math.floor(P[o + 2] / R);
        const h = hash(cx[i], cy[i], cz[i]);
        next[i] = head[h]; head[h] = i;
      }
      const lo = from + (k + j) * STEP;
      for (let i = 0; i < n; i++) {
        if (cx[i] === NONE) continue;
        const o = (i * BATCH + j) * 3;
        for (let s = 0; s < near.length; s++) {
          const X = cx[i] + near[s][0], Y = cy[i] + near[s][1], Z = cz[i] + near[s][2];
          for (let m = head[hash(X, Y, Z)]; m >= 0; m = next[m]) {
            if (cx[m] !== X || cy[m] !== Y || cz[m] !== Z || (s === 0 && m <= i)) continue;
            const q = (m * BATCH + j) * 3, x = P[o] - P[q], y = P[o + 1] - P[q + 1], z = P[o + 2] - P[q + 2], d2 = x * x + y * y + z * z;
            if (d2 > R2) continue;
            const u = V[o] - V[q], v = V[o + 1] - V[q + 1], w = V[o + 2] - V[q + 2], v2 = u * u + v * v + w * w, rv = x * u + y * v + z * w;
            const t = v2 > 0 ? Math.max(-half, Math.min(half, -rv / v2)) : 0;
            if (d2 + 2 * t * rv + t * t * v2 >= near2) continue;
            const c = closest(recs[i], recs[m], lo, lo + STEP);
            if (!c || c.d >= LIMIT_KM) continue;
            const p = state(recs[i], c.t)!;
            hits.push([i, m, c.t, c.d, c.v, Math.hypot(p[0], p[1], p[2]) - EARTH_KM]);
          }
        }
      }
    }
  }
  prop.dispose();
  return hits;
}
