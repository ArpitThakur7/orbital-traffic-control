import { EARTH_KM } from './orbit.ts';

export const MU = 398600.4418;
export const DAY = 86400, YEAR = 365.25 * DAY;
const J2 = 1.08262668e-3, OMEGA = 7.2921159e-5;
/** Below this height drag wins within hours, so the piece counts as burned up. */
export const BURN_KM = 120;

// Height (km), density (kg/m3), scale height (km): Vallado's exponential atmosphere, for average solar activity.
const AIR = [[100, 5.297e-7, 5.877], [110, 9.661e-8, 7.263], [120, 2.438e-8, 9.473], [130, 8.484e-9, 12.636], [140, 3.845e-9, 16.149], [150, 2.07e-9, 22.523], [180, 5.464e-10, 29.74], [200, 2.789e-10, 37.105], [250, 7.248e-11, 45.546], [300, 2.418e-11, 53.628], [350, 9.518e-12, 53.298], [400, 3.725e-12, 58.515], [450, 1.585e-12, 60.828], [500, 6.967e-13, 63.822], [600, 1.454e-13, 71.835], [700, 3.614e-14, 88.667], [800, 1.17e-14, 124.64], [900, 5.245e-15, 181.05], [1000, 3.019e-15, 268]];

/** Log density every kilometre, so the inner loop is a lookup. */
export const LOG_AIR = Float64Array.from({ length: 2000 }, (_, h) => { let r = AIR[0]; for (const x of AIR) if (h >= x[0]) r = x; return Math.log(r[1]) - (h - r[0]) / r[2]; });

/** How strongly each height swells and thins with the Sun's 11-year cycle: about 2.5 times either way at 800 km, nothing at 150 km. */
export const SWING = Float64Array.from({ length: 2000 }, (_, h) => 0.95 * Math.min(1, Math.max(0, (h - 150) / 550)));

// Yearly mean sunspot numbers, 2009 to 2025 (SILSO, rounded), as the measured strength of that cycle. Later years repeat an average cycle.
const SPOTS = [5, 25, 81, 85, 94, 113, 70, 40, 22, 7, 4, 9, 30, 83, 125, 155, 125];

/** Solar activity from -1 (quiet) to about 1.3 (very active) for a decimal year. */
export function activity(year: number) {
  const k = year - 2009.5, i = Math.floor(k);
  const spots = i >= 0 && i < SPOTS.length - 1 ? SPOTS[i] + (SPOTS[i + 1] - SPOTS[i]) * (k - i) : 65 - 60 * Math.cos(((year - 2019.9) / 11) * 2 * Math.PI);
  return Math.min(1.3, spots / 62 - 1);
}

/** One piece: size of orbit (km), its shape, tilt, node, perigee angle, place along the orbit (radians), and area over mass (m2/kg). */
export interface Piece { a: number; e: number; i: number; raan: number; argp: number; m: number; am: number }

/** Drag's pull on the orbit's size and shape per second, averaged over one lap. */
function drag(a: number, e: number, cosI: number, am: number, sun: number, out: [number, number]) {
  const N = 12, n = Math.sqrt(MU / a ** 3);
  let da = 0, de = 0;
  for (let k = 0; k < N; k++) {
    const c = Math.cos(((k + 0.5) / N) * Math.PI), h = a * (1 - e * c) - EARTH_KM, j = Math.min(1999, Math.max(0, h | 0)), f = h - j;
    const rho = Math.exp(LOG_AIR[j] + (j < 1999 ? (LOG_AIR[j + 1] - LOG_AIR[j]) * f : 0) + SWING[j] * sun), x = 1 + e * c, y = 1 - e * c, root = Math.sqrt(x / y);
    da += rho * x * root; de += rho * root * c;
  }
  // The air turns with the Earth, so prograde orbits meet a little less of it. 2.2 is the usual drag coefficient; 1000 turns kg/m3 and m2/kg into 1/km.
  const wind = (1 - ((a * (1 - e)) / Math.sqrt(MU / a)) * OMEGA * cosI) ** 2, k = 2.2 * am * 1000 * wind * n;
  out[0] = (-k * a * a * da) / N; out[1] = (-k * a * (1 - e * e) * de) / N;
}

/** Lets drag pull an orbit's size and shape down between two moments (seconds). Returns when it burned up, or Infinity. For long runs that don't need angles. */
export function sink(o: { a: number; e: number }, cosI: number, am: number, from: number, to: number, startYear: number) {
  const r: [number, number] = [0, 0];
  for (let now = from; now < to; ) {
    drag(o.a, o.e, cosI, am, activity(startYear + now / YEAR), r);
    const low = o.a * (1 - o.e) - EARTH_KM, dt = Math.min(to - now, r[0] < 0 ? Math.max(6, (low - 80) * 0.12) / -r[0] : Infinity);
    o.a += r[0] * dt; o.e = Math.max(0, o.e + r[1] * dt); now += dt;
    if (o.a * (1 - o.e) - EARTH_KM < BURN_KM) return now;
  }
  return Infinity;
}

export interface Track { a: Float32Array; e: Float32Array; raan: Float64Array; argp: Float64Array; m: Float64Array; /** Seconds until it burns up, or Infinity. */ end: number }

/** Follows one piece through the given times (seconds). The Earth's bulge turns the orbit, drag shrinks it. */
export function follow(p: Piece, times: ArrayLike<number>, startYear: number): Track {
  const K = times.length, t: Track = { a: new Float32Array(K), e: new Float32Array(K), raan: new Float64Array(K), argp: new Float64Array(K), m: new Float64Array(K), end: Infinity };
  let { a, e, raan, argp, m } = p, now = 0;
  const cosI = Math.cos(p.i), r: [number, number] = [0, 0], turn = 2 * Math.PI;
  // Thrown so hard that its low point is already in the air: it burns up the first time it gets there.
  if (a * (1 - e) - EARTH_KM < BURN_KM) t.end = (((-m % turn) + turn) % turn) / Math.sqrt(MU / a ** 3);
  for (let k = 0; k < K; k++) {
    while (now < times[k] && t.end === Infinity) {
      const sun = activity(startYear + now / YEAR);
      drag(a, e, cosI, p.am, sun, r);
      const low = a * (1 - e) - EARTH_KM, air = Math.max(6, (low - 80) * 0.12); // let the orbit sink at most a small part of the air's thickness per step
      const dt = Math.min(times[k] - now, 60 * DAY, r[0] < 0 ? air / -r[0] : Infinity), n = Math.sqrt(MU / a ** 3), bulge = (1.5 * J2 * n * (EARTH_KM / (a * (1 - e * e))) ** 2);
      const a2 = a + r[0] * dt;
      if (a2 * (1 - Math.max(0, e + r[1] * dt)) - EARTH_KM < BURN_KM) { t.end = now + dt * Math.min(1, Math.max(0, (low - BURN_KM) / Math.max(1e-6, low - (a2 * (1 - Math.max(0, e + r[1] * dt)) - EARTH_KM)))); break; }
      raan -= bulge * cosI * dt; argp += bulge * (2 - 2.5 * Math.sin(p.i) ** 2) * dt;
      m += (n + Math.sqrt(MU / a2 ** 3)) * 0.5 * dt;
      a = a2; e = Math.max(0, e + r[1] * dt); now += dt;
    }
    t.a[k] = a; t.e[k] = e; t.raan[k] = raan; t.argp[k] = argp; t.m[k] = m;
  }
  return t;
}
