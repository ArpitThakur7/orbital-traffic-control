import { forces, type Forces } from './forces.ts';
import { G, IRON, ROCK, coldEnergy, inside, root3 } from './matter.ts';

/** Planets made of particles that all weigh the same (kg) and reach equally far (reach, m). Metres, seconds, joules per kilogram. */
export interface Cloud {
  n: number; kg: number; reach: number; t: number; /** Length of the next step, s. */ dt: number;
  at: Float64Array; v: Float64Array; u: Float64Array; rho: Float64Array; iron: Uint8Array;
  /** Push (m/s2) and heating (W/kg) now and one step ago, and the speed and energy to expect at the end of the step. */ a: Float64Array; du: Float64Array; aWas: Float64Array; duWas: Float64Array; vNext: Float64Array; uNext: Float64Array; /** 0 to 1: how much viscosity each one gets. */ calm: Float64Array;
}
const NEIGHBOURS = 50, STEP = 0.4;

const cloud = (n: number, kg: number, reach: number): Cloud => { const f = (k: number) => new Float64Array(n * k); return { n, kg, reach, t: 0, dt: 0, at: f(3), v: f(3), u: f(1), rho: f(1), iron: new Uint8Array(n), a: f(3), du: f(1), aWas: f(3), duWas: f(1), vNext: f(3), uNext: f(1), calm: f(1).fill(1) }; };

/** A cold planet at rest, already close to balance. core: share of its mass that is iron. */
export function planet(kg: number, core: number, n: number): Cloud {
  const { r, rho } = inside(kg, core), out = cloud(n, kg / n, root3((NEIGHBOURS * kg) / n / ((4 / 3) * Math.PI * 4500))), layers = r.length, irons = Math.round(n * core);
  // Points of a face-centred grid around an odd spot, nearest first. Each keeps its direction and moves to the radius that has the right mass inside it.
  const size = Math.ceil(root3((3 * n) / (2 * Math.PI))) + 2, dots: number[][] = [];
  for (let i = -size; i <= size; i++) for (let j = -size; j <= size; j++) for (let k = -size; k <= size; k++) if (!((i + j + k) & 1)) { const p = [i + 0.31, j + 0.17, k + 0.43], d = Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]); if (d <= size) dots.push([...p, d]); }
  dots.sort((a, b) => a[3] - b[3]);
  for (let i = 0; i < n; i++) {
    const m = ((i + 0.5) / n) * layers, k = Math.min(layers - 1, Math.floor(m)), cube = (x: number) => x * x * x, in3 = k ? cube(r[k - 1]) : 0, R = root3(in3 + (m - k) * (cube(r[k]) - in3)), d = dots[i];
    for (let c = 0; c < 3; c++) out.at[3 * i + c] = (d[c] / d[3]) * R;
    out.iron[i] = i < irons ? IRON : ROCK; out.u[i] = coldEnergy(out.iron[i], rho[k]);
  }
  return out;
}

/** Works out push, heating and the next step's length from where everything is. */
export function feel(c: Cloud, f: Forces) {
  f.sort(c.at, c.vNext); f.crowd(0, c.n); f.state(c.uNext, c.iron, c.calm); f.out.fill(0); f.pull(0, c.n); use(c, f, f.press());
}
export function use(c: Cloud, f: Forces, fastest: number) {
  // Every pull has an equal pull back, but a tree only sees that roughly. Its small leftover would push the whole cloud along, so it is taken out.
  const w = f.out; let mx = 0, my = 0, mz = 0; for (let q = 0; q < 8 * c.n; q += 8) { mx += w[q]; my += w[q + 1]; mz += w[q + 2]; }
  mx /= c.n; my /= c.n; mz /= c.n;
  c.aWas.set(c.a); c.duWas.set(c.du);
  for (let i = 0; i < c.n; i++) {
    const o = f.order[i], q = 8 * i; c.a[3 * o] = w[q] - mx; c.a[3 * o + 1] = w[q + 1] - my; c.a[3 * o + 2] = w[q + 2] - mz; c.du[o] = w[q + 3]; c.rho[o] = f.is[4 * i + 2];
    const squeeze = Math.abs(w[q + 4]), turn = Math.sqrt(w[q + 5] * w[q + 5] + w[q + 6] * w[q + 6] + w[q + 7] * w[q + 7]); c.calm[o] = squeeze / (squeeze + turn + (1e-3 * f.is[4 * i + 1] * f.is[4 * i + 2]) / c.reach);
  }
  if (!c.dt) { c.aWas.set(c.a); c.duWas.set(c.du); }
  c.dt = (STEP * c.reach) / fastest;
}

/** One step is drift, then the forces (feel, or shared out over workers), then kick. Second-order leapfrog. The guess for the end of the step carries on half of the last change: with none or all of it, energy drifts five times as fast. */
export function drift(c: Cloud) {
  const h = c.dt / 2; c.t += c.dt;
  for (let i = 0; i < 3 * c.n; i++) { c.v[i] += c.a[i] * h; c.at[i] += c.v[i] * c.dt; c.vNext[i] = c.v[i] + (1.5 * c.a[i] - 0.5 * c.aWas[i]) * h; }
  for (let i = 0; i < c.n; i++) { c.u[i] += c.du[i] * h; c.uNext[i] = c.u[i] + (1.5 * c.du[i] - 0.5 * c.duWas[i]) * h; }
}
/** h: half the length of the step that drift made. */
export function kick(c: Cloud, h: number) { for (let i = 0; i < 3 * c.n; i++) c.v[i] += c.a[i] * h; for (let i = 0; i < c.n; i++) c.u[i] += c.du[i] * h; }
export function step(c: Cloud, f: Forces) { const h = c.dt / 2; drift(c); feel(c, f); kick(c, h); }
/** Gets a cloud ready for its first step. */
export function begin(c: Cloud): Forces { const f = forces(c.n, c.kg, c.reach); c.vNext.set(c.v); c.uNext.set(c.u); feel(c, f); return f; }

/** After a step: brakes and cools a planet, so it finds its own balance. */
export function rest(c: Cloud) { for (let i = 0; i < c.n; i++) c.u[i] = coldEnergy(c.iron[i], c.rho[i]); const keep = 1 - Math.min(0.5, c.dt / 300); for (let i = 0; i < 3 * c.n; i++) c.v[i] *= keep; }
export function settle(c: Cloud, steps: number) { const f = begin(c); for (let k = 0; k < steps; k++) { step(c, f); rest(c); } c.v.fill(0); c.t = 0; return c; }

/** Motion, heat and gravity, in joules. Adds up every pair, so only for checks. */
export function energy(c: Cloud) {
  let motion = 0, heat = 0, pull = 0;
  for (let i = 0; i < c.n; i++) { heat += c.u[i]; for (let d = 0; d < 3; d++) motion += c.v[3 * i + d] ** 2 / 2; }
  for (let i = 0; i < c.n; i++) for (let j = 0; j < i; j++) { const r = Math.hypot(c.at[3 * i] - c.at[3 * j], c.at[3 * i + 1] - c.at[3 * j + 1], c.at[3 * i + 2] - c.at[3 * j + 2]), q = r / c.reach; pull -= q >= 1 ? 1 / r : (3 - q * q * (7 + q * q * (-21 + q * (28 + q * (-15 + 3 * q))))) / c.reach; }
  return { motion: motion * c.kg, heat: heat * c.kg, pull: pull * G * c.kg * c.kg };
}

/**
 * Throws b at a. speed: m/s when they first touch. offset: 0 for head on, 1 for a graze (the sine of the angle between b's path and the line through both middles).
 * They start apart times that distance from each other, or as far as they ever were when they are too slow to have come from there, on the paths gravity would have brought them in on, with their shared middle at zero and standing still.
 */
export function meet(a: Cloud, b: Cloud, speed: number, offset: number, apart = 2.5): Cloud {
  if (Math.abs(a.kg / b.kg - 1) > 0.01) throw new Error('Both planets need particles of the same mass');
  const size = (c: Cloud) => { let r = 0; for (let i = 0; i < c.n; i++) r = Math.max(r, c.at[3 * i] * c.at[3 * i] + c.at[3 * i + 1] * c.at[3 * i + 1] + c.at[3 * i + 2] * c.at[3 * i + 2]); return Math.sqrt(r) + root3(c.kg / 3500) / 2; };
  const touch = size(a) + size(b), gm = G * (a.n * a.kg + b.n * b.kg), c = cloud(a.n + b.n, a.kg, a.reach);
  // Backwards in time from the touch, as two points.
  let x = touch * Math.sqrt(1 - offset * offset), y = touch * offset, vx = speed, vy = 0; const h = touch / speed / 500, half = () => { const r = Math.sqrt(x * x + y * y), s = (gm / (r * r * r)) * (h / 2); vx -= x * s; vy -= y * s; };
  for (let k = 0; k < 5000 && x * x + y * y < apart * apart * touch * touch && x * vx + y * vy >= 0; k++) { half(); x += vx * h; y += vy * h; half(); }
  const part = b.n / c.n;
  c.at.set(a.at); c.at.set(b.at, 3 * a.n); c.u.set(a.u); c.u.set(b.u, a.n); c.iron.set(a.iron); c.iron.set(b.iron, a.n);
  for (let i = 0; i < c.n; i++) { const s = i < a.n ? -part : 1 - part; c.at[3 * i] += x * s; c.at[3 * i + 1] += y * s; c.v[3 * i] -= vx * s; c.v[3 * i + 1] -= vy * s; }
  return c;
}
