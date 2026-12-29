/** Rock and iron under any pressure, and the inside of a planet at rest. Metres, seconds, kilograms, joules per kilogram, kelvin. */
export const G = 6.6743e-11, ROCK = 0, IRON = 1;

/** Tillotson's equation of state. Rock is olivine (Marinova et al. 2011), iron is Benz et al. 1987, both as printed in Reinhardt and Stadel 2017, table A1. heat: J/kg/K, three times the gas constant per mole of atoms. */
export const MATTER = [
  { rho: 3500, a: 0.5, b: 1.4, A: 1.31e11, B: 4.9e10, e0: 5.5e8, boils: 4.5e6, gone: 1.45e7, heat: 1240 },
  { rho: 7860, a: 0.5, b: 1.5, A: 1.28e11, B: 1.05e11, e0: 9.5e6, boils: 1.42e6, gone: 8.45e6, heat: 447 },
];
/** e to the power -x, and the cube root. The built-in ones differ in the last digit between browsers, and a crash magnifies that. fade is good to 2 parts in 100,000 below x = 5. */
const fade = (x: number) => { const y = x / 1024; let s = 1 + y + (y * y) / 2; for (let k = 0; k < 10; k++) s *= s; return 1 / s; };
export const root3 = (x: number) => { let y = Math.sqrt(x); for (let k = 0; k < 40; k++) y = (2 * y + x / (y * y)) / 3; return y; };

/** Slowest sound (m/s) for matter too thin to push back. */
const SLOW = 500;
/** Pressure (Pa) and speed of sound (m/s) into out. No pull when stretched: it is liquid or broken, so it falls apart instead. */
export function squeeze(kind: number, rho: number, u: number, out: Float64Array) {
  const { rho: rho0, a, b, A, B, e0, boils, gone } = MATTER[kind], e = u > 0 ? u : 0, n = rho / rho0, m = n - 1, w = e / (e0 * n * n) + 1, g = b / w, turn = (b * (w - 1)) / (w * w);
  let p = 0, byRho = 0, byU = 0, vapour = 0;
  if (n < 1 && e > boils) {
    vapour = e >= gone ? 1 : (e - boils) / (gone - boils);
    const z = 1 / n - 1, far = fade(5 * z * z), near = fade(5 * z), s = 5 / (n * rho), cold = A * m * near;
    p = a * rho * e + (g * rho * e + cold) * far;
    byRho = a * e + far * ((g + 2 * turn) * e + (A * near) / rho0 + (g * rho * e + cold) * 2 * z * s + cold * s);
    byU = rho * (a + far * (g - turn));
  }
  if (vapour < 1) {
    const q = (a + g) * rho * e + A * m + B * m * m, k = 1 - vapour;
    byU = vapour * byU + k * rho * (a + g - turn) + (vapour ? (p - q) / (gone - boils) : 0);
    byRho = vapour * byRho + k * ((a + g + 2 * turn) * e + (A + 2 * B * m) / rho0);
    p = vapour * p + k * q;
  }
  const c2 = p > 0 ? byRho + (p / (rho * rho)) * byU : 0;
  out[0] = p > 0 ? p : 0; out[1] = c2 > SLOW * SLOW ? Math.sqrt(c2) : SLOW;
}

/** Energy and pressure when squeezed slowly from cold, for each kind, in steps of a hundredth of the resting density up to 8 times it. */
const FINE = 100, COLD = MATTER.map((q, kind) => {
  const n = 7 * FINE + 1, u = new Float64Array(n), p = new Float64Array(n), d = q.rho / FINE, out = new Float64Array(2);
  const slope = (rho: number, e: number) => { squeeze(kind, rho, e, out); return out[0] / (rho * rho); };
  for (let k = 0; k < n; k++) { const rho = q.rho + k * d; squeeze(kind, rho, u[k], out); p[k] = out[0]; if (k + 1 < n) u[k + 1] = u[k] + d * slope(rho + d / 2, u[k] + (d / 2) * slope(rho, u[k])); }
  return { u, p };
});
const read = (t: Float64Array, x: number) => { const k = Math.min(t.length - 2, Math.floor(x)); return t[k] + (x - k) * (t[k + 1] - t[k]); };
/** Energy (J/kg) of matter squeezed slowly to this density. */
export const coldEnergy = (kind: number, rho: number) => (rho <= MATTER[kind].rho ? 0 : read(COLD[kind].u, (rho / MATTER[kind].rho - 1) * FINE));
/** Density at which cold matter pushes back this hard. */
export function coldDensity(kind: number, pascal: number) {
  const { p } = COLD[kind]; let lo = 0, hi = p.length - 1;
  while (hi - lo > 1) { const k = (lo + hi) >> 1; if (p[k] > pascal) hi = k; else lo = k; }
  return MATTER[kind].rho * (1 + (lo + (pascal - p[lo]) / (p[hi] - p[lo])) / FINE);
}
/**
 * How hot it is, for drawing. Matter thinner than at rest boils: between the two energies where that starts and ends, more heat makes more vapour and doesn't warm it.
 * shortcut: one heat capacity and no latent heat of melting, needs a full table (ANEOS) if temperatures are ever quoted as exact.
 */
export function kelvin(kind: number, rho: number, u: number) {
  const { rho: rho0, boils, gone, heat } = MATTER[kind], thin = Math.min(1, Math.max(0, 5 * (1 - rho / rho0))), vapour = thin * Math.max(0, Math.min(u, gone) - boils);
  return 300 + Math.max(0, u - vapour - coldEnergy(kind, rho)) / heat;
}

export interface Inside { /** Outer radius of each layer, m. */ r: Float64Array; rho: Float64Array; p: Float64Array }
/** A cold planet in balance, as layers of equal mass from the middle out. core: share of the mass that is iron. */
export function inside(kg: number, core: number, layers = 500): Inside {
  const dm = kg / layers, r = new Float64Array(layers), rho = new Float64Array(layers), p = new Float64Array(layers), kind = (k: number) => ((k + 0.5) / layers < core ? IRON : ROCK), ball = (4 / 3) * Math.PI;
  for (let k = 0; k < layers; k++) rho[k] = MATTER[kind(k)].rho;
  for (let turn = 0; turn < 100; turn++) {
    let v = 0, top = 0; for (let k = 0; k < layers; k++) { v += dm / rho[k]; r[k] = root3(v / ball); }
    for (let k = layers - 1; k >= 0; k--) { const r2 = r[k] * r[k], add = (G * (k + 1) * dm * dm) / (4 * Math.PI * r2 * r2); p[k] = top + add / 2; top += add; rho[k] = (rho[k] + coldDensity(kind(k), p[k])) / 2; }
  }
  return { r, rho, p };
}
