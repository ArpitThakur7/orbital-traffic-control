import { ecfToLookAngles, eciToEcf, eciToGeodetic, gstime, json2satrec, propagate, shadowFraction, sunPos, jday, type SatRec } from 'satellite.js';
import type { SpaceObject } from './types.ts';

export const EARTH_KM = 6378.137;
const MU = 398600.4418, RAD = Math.PI / 180, AU_KM = 149597870.7;

export type Vec = { x: number; y: number; z: number };
export interface Observer { lat: number; lon: number }
export type Regime = 'LEO' | 'MEO' | 'GEO' | 'HEO';

export const toRecord = (o: SpaceObject): SatRec =>
  json2satrec({
    OBJECT_NAME: o.name, OBJECT_ID: o.intl, NORAD_CAT_ID: o.id, EPOCH: o.epoch, MEAN_MOTION: o.meanMotion, ECCENTRICITY: o.ecc, INCLINATION: o.inc,
    RA_OF_ASC_NODE: o.raan, ARG_OF_PERICENTER: o.argp, MEAN_ANOMALY: o.ma, BSTAR: o.bstar, MEAN_MOTION_DOT: o.ndot, MEAN_MOTION_DDOT: o.nddot,
    EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U', ELEMENT_SET_NO: 999, REV_AT_EPOCH: 0,
  } as Parameters<typeof json2satrec>[0]);

export function altitudes(meanMotion: number, ecc: number) {
  const a = Math.cbrt(MU / ((meanMotion * 2 * Math.PI) / 86400) ** 2);
  return { perigee: a * (1 - ecc) - EARTH_KM, apogee: a * (1 + ecc) - EARTH_KM };
}

export function regime(meanMotion: number, ecc: number): Regime {
  if (ecc > 0.25) return 'HEO';
  if (altitudes(meanMotion, ecc).apogee < 2000) return 'LEO';
  return meanMotion > 0.99 && meanMotion < 1.01 && ecc < 0.01 ? 'GEO' : 'MEO';
}

export function stateAt(rec: SatRec, ms: number) {
  const s = propagate(rec, new Date(ms));
  if (!s) return null;
  const { position: p, velocity: v } = s, date = new Date(ms), g = eciToGeodetic(p, gstime(date));
  return { p, v, lat: g.latitude / RAD, lon: g.longitude / RAD, alt: g.height, speed: Math.hypot(v.x, v.y, v.z) };
}

/** Same curve as the point shader, so picking and labels land on the drawn dot. h is the gap in seconds. */
export function hermite(p0: ArrayLike<number>, v0: ArrayLike<number>, p1: ArrayLike<number>, v1: ArrayLike<number>, i: number, u: number, h: number) {
  const u2 = u * u, u3 = u2 * u, a = 2 * u3 - 3 * u2 + 1, b = (u3 - 2 * u2 + u) * h, c = 3 * u2 - 2 * u3, d = (u3 - u2) * h;
  return a * p0[i] + b * v0[i] + c * p1[i] + d * v1[i];
}

/** Azimuth clockwise from north and elevation, in degrees. gmst comes from gstime(date). */
export function look(p: Vec, gmst: number, at: Observer) {
  const l = ecfToLookAngles({ latitude: at.lat * RAD, longitude: at.lon * RAD, height: 0 }, eciToEcf(p, gmst));
  return { az: ((l.azimuth / RAD) + 360) % 360, el: l.elevation / RAD, range: l.rangeSat };
}

const sun = (ms: number) => sunPos(jday(new Date(ms))).rsun;
export const sunKm = (ms: number): Vec => { const s = sun(ms); return { x: s.x * AU_KM, y: s.y * AU_KM, z: s.z * AU_KM }; };

export interface Pass { rise: number; peak: number; set: number; maxEl: number; riseAz: number; setAz: number; visible: boolean }

/** Times the object is at least minEl degrees above the horizon. "visible" means it is sunlit while the ground is dark. */
export function passes(rec: SatRec, at: Observer, from: number, hours = 24, minEl = 10): Pass[] {
  const STEP = 20e3, end = from + hours * 3600e3, out: Pass[] = [];
  const see = (ms: number) => { const s = propagate(rec, new Date(ms)); return s ? { ...look(s.position, gstime(new Date(ms)), at), p: s.position } : null; };
  const up = (ms: number) => (see(ms)?.el ?? -90) >= minEl;
  const edge = (lo: number, hi: number) => { const was = up(lo); while (hi - lo > 200) { const m = (lo + hi) / 2; if (up(m) === was) lo = m; else hi = m; } return (lo + hi) / 2; };
  let rise = up(from) ? from : 0;
  for (let t = from + STEP; t <= end; t += STEP) {
    const now = up(t);
    if (now && !rise) rise = edge(t - STEP, t);
    if (rise && (!now || t + STEP > end)) {
      const set = now ? end : edge(t - STEP, t);
      let peak = rise, maxEl = -90, visible = false;
      for (let s = rise; s <= set; s += Math.max(1000, (set - rise) / 200)) {
        const v = see(s);
        if (!v) continue;
        if (v.el > maxEl) { maxEl = v.el; peak = s; }
        visible ||= look(sunKm(s), gstime(new Date(s)), at).el < -6 && shadowFraction(sun(s), v.p) < 0.5;
      }
      out.push({ rise, peak, set, maxEl, riseAz: see(rise)?.az ?? 0, setAz: see(set)?.az ?? 0, visible });
      rise = 0;
    }
  }
  return out;
}

/** The observer's position and east/north/up directions in the satellites' own frame: one setup, then cheap per object. */
export function skyBasis(at: Observer, gmst: number) {
  const f = 1 / 298.257223563, e2 = f * (2 - f), la = at.lat * RAD, th = at.lon * RAD + gmst;
  const sl = Math.sin(la), cl = Math.cos(la), st = Math.sin(th), ct = Math.cos(th), n = EARTH_KM / Math.sqrt(1 - e2 * sl * sl);
  return { o: [n * cl * ct, n * cl * st, n * (1 - e2) * sl], e: [-st, ct, 0], n: [-sl * ct, -sl * st, cl], u: [cl * ct, cl * st, sl] };
}

export function skyPoint(p: ArrayLike<number>, b: ReturnType<typeof skyBasis>) {
  const x = p[0] - b.o[0], y = p[1] - b.o[1], z = p[2] - b.o[2], dot = (v: number[]) => x * v[0] + y * v[1] + z * v[2];
  return { el: Math.asin(dot(b.u) / Math.hypot(x, y, z)) / RAD, az: (Math.atan2(dot(b.e), dot(b.n)) / RAD + 360) % 360 };
}
