import { SHATTER, area, energy, orbitOf, pieceCount, shatter } from '../../shared/breakup.ts';
import { DAY, MU, YEAR, follow } from '../../shared/decay.ts';
import { HARMFUL, fall, guess, launch, partsOf } from '../../shared/entry.ts';
import { EARTH_KM } from '../../shared/orbit.ts';
import type { Crash } from '../lab.ts';

export const YEARS = 50, SHELL_KM = 25, SHELLS = 80;
/** Moments the orbits are worked out for, in seconds after the crash: closer together at first. */
export const TIMES = Float64Array.from({ length: 64 }, (_, k) => (k ? 0.5 * DAY * ((YEARS * YEAR) / (0.5 * DAY)) ** ((k - 1) / 62) : 0));

export interface Parent { a: number; e: number; i: number; raan: number; argp: number; m: number; n: number; raanRate: number; argpRate: number }
export interface Sim {
  n: number; smallest: number; whole: boolean; jPerG: number; over10: number; over1: number;
  /** Per piece. */ from: Uint8Array; size: Float32Array; am: Float32Array; dv: Float32Array; inc: Float32Array; m0: Float64Array; n0: Float64Array; end: Float64Array; raan0: Float32Array; argp0: Float32Array;
  /** Per piece and moment. Angles are how far each has drifted from its parent's own steady turning. */ a: Float32Array; e: Float32Array; raan: Float32Array; argp: Float32Array;
  parents: [Parent, Parent]; /** Pieces over 10 cm per cubic km, by moment and 25 km shell. */ density: Float32Array;
}

/** The part of an object that stayed in one piece. It is the only one that gets no kick. */
export const leftover = (sim: Pick<Sim, 'dv'>, i: number) => !sim.dv[i * 3] && !sim.dv[i * 3 + 1] && !sim.dv[i * 3 + 2];

/** For each piece, what would reach the ground: kg, and the area (m2) where it would hurt someone. */
export interface Ground { lands: Float32Array; harms: Float32Array }
/** Flies every piece that has a chance down through the air. Takes a few seconds, so it runs after the film has what it needs. */
export function landing(sim: Pick<Sim, 'n' | 'size' | 'am' | 'dv' | 'from'>, { a, b }: Crash): Ground {
  const entry = launch(0, 0, 95, 7.4, 45, 0.4), out = { lands: new Float32Array(sim.n), harms: new Float32Array(sim.n) };
  for (let i = 0; i < sim.n; i++) {
    if (sim.am[i] > 0.25) continue; // too light: in tests nothing above 0.17 m2/kg ever landed
    for (const part of leftover(sim, i) ? partsOf([a, b][sim.from[i]].type, area(sim.size[i]) / sim.am[i]) : [guess(sim.size[i], sim.am[i]).part]) { const f = fall(part, entry); out.lands[i] += f.kg * part.count; out.harms[i] += f.joules >= HARMFUL ? f.reach * part.count : 0; }
  }
  return out;
}

const CAP = 8000;

export function simulate({ a: A, b: B, kms, at, seed, overlap }: Crash, cap = CAP): Sim {
  const over = (metres: number) => pieceCount(A.kg * overlap, B.kg * overlap, kms, metres), whole = !B.kg || energy(A.kg, B.kg, kms) >= SHATTER, one = over(1), smallest = Math.min(0.1, Math.max(0.03, (cap / one) ** (-1 / 1.71)));
  const parents = [A, B].map(({ orbit }) => { const o = orbitOf(orbit)!, n = Math.sqrt(MU / o.a ** 3), d = 100 * DAY, t = follow({ ...o, am: 0 }, [0, d], 2020); return { ...o, n, raanRate: (t.raan[1] - o.raan) / d, argpRate: (t.argp[1] - o.argp) / d }; }) as [Parent, Parent];
  const pieces = shatter(A, B, kms, smallest, seed, overlap), K = TIMES.length, start = 1970 + at / 1000 / YEAR;
  const kept = pieces.flatMap((f) => { const s = [A, B][f.from].orbit, o = orbitOf([s[0], s[1], s[2], s[3] + f.dv[0], s[4] + f.dv[1], s[5] + f.dv[2]]); return o && o.e < 0.9 ? [{ f, o }] : []; }), n = kept.length;
  const f32 = (k: number) => new Float32Array(n * k), f64 = () => new Float64Array(n);
  const sim: Sim = { n, smallest, whole, jPerG: energy(A.kg, B.kg, kms), over10: over(0.1), over1: over(0.01), from: new Uint8Array(n), size: f32(1), am: f32(1), dv: f32(3), inc: f32(1), m0: f64(), n0: f64(), end: f64(), raan0: f32(1), argp0: f32(1), a: f32(K), e: f32(K), raan: f32(K), argp: f32(K), parents, density: new Float32Array(K * SHELLS) };
  kept.forEach(({ f, o }, i) => {
    const p = parents[f.from], t = follow({ ...o, am: f.am }, TIMES, start);
    sim.from[i] = f.from; sim.size[i] = f.size; sim.am[i] = f.am; sim.dv.set(f.dv, i * 3); sim.inc[i] = o.i; sim.m0[i] = o.m; sim.n0[i] = Math.sqrt(MU / o.a ** 3); sim.end[i] = t.end; sim.raan0[i] = o.raan; sim.argp0[i] = o.argp;
    for (let k = 0; k < K; k++) {
      const at = i * K + k;
      sim.a[at] = t.a[k]; sim.e[at] = t.e[k]; sim.raan[at] = t.raan[k] - o.raan - p.raanRate * TIMES[k]; sim.argp[at] = t.argp[k] - o.argp - p.argpRate * TIMES[k];
      if (t.end <= TIMES[k] || f.size < 0.1) continue;
      for (let j = 0; j < 12; j++) { const M = ((j + 0.5) / 12) * Math.PI; let E = M; for (let q = 0; q < 4; q++) E = M + t.e[k] * Math.sin(E); const s = Math.floor((t.a[k] * (1 - t.e[k] * Math.cos(E)) - EARTH_KM) / SHELL_KM); if (s >= 0 && s < SHELLS) sim.density[k * SHELLS + s] += 1 / 12; }
    }
  });
  for (let k = 0; k < K; k++) for (let s = 0; s < SHELLS; s++) { const lo = EARTH_KM + s * SHELL_KM; sim.density[k * SHELLS + s] /= (4 / 3) * Math.PI * ((lo + SHELL_KM) ** 3 - lo ** 3); }
  return sim;
}

if (typeof self !== 'undefined' && 'postMessage' in self && typeof document === 'undefined')
  self.onmessage = (e: MessageEvent<Crash>) => { const sim = simulate(e.data); self.postMessage({ sim }); self.postMessage({ ground: landing(sim, e.data) }); };
