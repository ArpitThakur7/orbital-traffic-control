import { MU } from './decay.ts';
import { EARTH_KM } from './orbit.ts';
import { cross, dot, unit, type V3 } from './encounter.ts';

/** Falling through the air: where each part of a satellite, rocket or fragment comes down, how hot it gets, and whether it survives. SI units unless a name says km. */

const OMEGA = 7.2921159e-5, SB = 5.67e-8, FLAT = 1 / 298.257, RAD = Math.PI / 180;
// Height (km), density (kg/m3), scale height (km): Vallado's exponential atmosphere, below the part decay.ts uses.
const AIR = [[0, 1.225, 7.249], [25, 3.899e-2, 6.349], [30, 1.774e-2, 6.682], [40, 3.972e-3, 7.554], [50, 1.057e-3, 8.382], [60, 3.206e-4, 7.714], [70, 8.77e-5, 6.549], [80, 1.905e-5, 5.799], [90, 3.396e-6, 5.382], [100, 5.297e-7, 5.877], [110, 9.661e-8, 7.263], [120, 2.438e-8, 9.473]];
export function airDensity(km: number) { let r = AIR[0]; for (const x of AIR) if (km >= x[0]) r = x; return r[1] * Math.exp((r[0] - Math.max(0, km)) / r[2]); }

export type Material = 'aluminium' | 'titanium' | 'steel' | 'composite' | 'glass';
/** Density (kg/m3), heat to warm 1 kg by 1 degree, melting point (K), heat to melt 1 kg, and how well it glows heat away. Typical textbook values. A composite chars instead of melting, so its figures stand for the char. */
export const MATERIALS: Record<Material, { label: string; density: number; warm: number; melts: number; melt: number; glow: number }> = {
  aluminium: { label: 'Aluminium', density: 2700, warm: 1000, melts: 870, melt: 3.9e5, glow: 0.3 },
  titanium: { label: 'Titanium', density: 4430, warm: 750, melts: 1920, melt: 3.9e5, glow: 0.6 },
  steel: { label: 'Steel', density: 7800, warm: 650, melts: 1750, melt: 2.8e5, glow: 0.7 },
  composite: { label: 'Carbon composite', density: 1600, warm: 1200, melts: 3300, melt: 1.2e7, glow: 0.85 },
  glass: { label: 'Glass', density: 2500, warm: 1100, melts: 1900, melt: 1.5e6, glow: 0.85 },
};

export interface Part { name: string; kg: number; /** Width and length in metres; a ball has both the same, a sheet is thin. */ wide: number; long: number; shape: 'ball' | 'tube' | 'sheet' | 'box'; of: Material; /** Solid lumps shrink as they melt. Tanks and shells get thinner. */ solid?: boolean; /** How many alike. */ count: number }
/** Area it shows the air, averaged over tumbling, and area that heats up (m2). For any rounded body the first is a quarter of the second. */
export function areas({ shape, wide: w, long: l }: Part) { const skin = shape === 'ball' ? Math.PI * w * w : shape === 'tube' ? Math.PI * w * l + (Math.PI * w * w) / 2 : shape === 'sheet' ? 2 * w * l : 2 * w * w + 4 * w * l; return { front: skin / 4, skin }; }
const DRAG = { ball: [0.92, 0.5], tube: [1.25, 0.9], sheet: [1.6, 1.2], box: [1.5, 1.05] } as const; // fast, slow

/** Position (km) and speed over the ground (km/s), turning with the Earth. */
export interface Start { at: V3; v: V3 }
export const toXYZ = (lat: number, lon: number, r = 1): V3 => [r * Math.cos(lat * RAD) * Math.cos(lon * RAD), r * Math.cos(lat * RAD) * Math.sin(lon * RAD), r * Math.sin(lat * RAD)];
export const toLatLon = (p: ArrayLike<number>) => ({ lat: Math.asin(p[2] / Math.hypot(p[0], p[1], p[2])) / RAD, lon: Math.atan2(p[1], p[0]) / RAD });
/** Sea level under a point. The Earth is 21 km fatter at the equator, which matters to something skimming in at one degree. */
const sea = (p: ArrayLike<number>) => EARTH_KM * (1 - FLAT * (p[2] * p[2]) / (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]));
export const heightOf = (p: ArrayLike<number>) => Math.hypot(p[0], p[1], p[2]) - sea(p);
/** Unit vectors east, north and up at a place. */
export function frame(lat: number, lon: number) { const up = toXYZ(lat, lon), east: V3 = [-Math.sin(lon * RAD), Math.cos(lon * RAD), 0]; return { up, east, north: cross(up, east) }; }
/** Heading is clockwise from north, dive is degrees below level. */
export function launch(lat: number, lon: number, km: number, kms: number, heading: number, dive: number): Start {
  const { up, east, north } = frame(lat, lon), r = sea(up) + km, c = Math.cos(dive * RAD) * kms, h = heading * RAD;
  return { at: up.map((x) => x * r) as V3, v: [0, 1, 2].map((k) => (east[k] * Math.sin(h) + north[k] * Math.cos(h)) * c - up[k] * Math.sin(dive * RAD) * kms) as V3 };
}
/** Compass heading over the ground of a circular orbit with this tilt, where it crosses a latitude. */
export function headingAt(lat: number, tilt: number, northbound: boolean) {
  const s = Math.max(-1, Math.min(1, Math.cos(tilt * RAD) / Math.cos(lat * RAD))), east = 7.8 * s - 0.465 * Math.cos(lat * RAD), north = 7.8 * Math.sqrt(1 - s * s) * (northbound ? 1 : -1);
  return (Math.atan2(east, north) / RAD + 360) % 360;
}

export interface Fall {
  part: Part; /** Rows of seconds, x, y, z (km), speed (km/s), temperature (K), share of mass left. */ path: Float32Array; steps: number;
  /** Mass that reaches the ground. 0 when it burns away. */ kg: number; hottest: number; lat: number; lon: number; seconds: number; /** m/s */ speed: number; joules: number; /** Height it was gone at, km. */ gone: number;
  /** Ground area in which a person would be hit, m2 (NASA's formula, with 0.36 m2 for a person). */ reach: number;
}
export const ROW = 7;
/** Share of its mass at which a part is gone: a solid lump melts to nothing, a panel or shell comes apart once half has melted. */
const gone = (p: Part) => p.kg * (p.solid ? 0.02 : 0.5);

/** Flies one part to the ground or until it has melted away. Tumbling, no lift, no wind. */
export function fall(part: Part, start: Start, warm = 300): Fall {
  const m = MATERIALS[part.of], { front, skin } = areas(part), [fast, slow] = DRAG[part.shape], nose = Math.max(0.005, Math.min(part.wide, part.long) / 2), rows: number[] = [];
  let [x, y, z] = start.at, [vx, vy, vz] = start.v, kg = part.kg, T = warm, t = 0, hottest = T, soak = 0, noted = -9;
  const size = () => (part.solid ? Math.cbrt(kg / part.kg) : 1);
  for (let n = 0; n < 40000; n++) {
    const r = Math.hypot(x, y, z), h = r - sea([x, y, z]), v = Math.hypot(vx, vy, vz), s = size();
    if (h <= 0 || kg < gone(part)) break;
    if (t - noted >= (h > 20 ? 1 : 4)) { rows.push(t, x, y, z, v, T, kg / part.kg); noted = t; }
    const rho = airDensity(h), sound = 0.3, thin = Math.min(1, Math.max(0, (Math.log10(8.1e-8 / rho / nose) + 2) / 3)); // from thick air to separate molecules
    const mach = v / sound, cd = (mach > 2 ? fast : mach < 0.8 ? slow : slow + ((fast - slow) * (mach - 0.8)) / 1.2) * (1 - thin) + 2.2 * thin;
    const pull = (0.5 * rho * cd * front * s * s * v * 1000) / kg; // 1/s
    // Heating at the nose (Sutton and Graves), averaged over a tumbling body.
    const V = v * 1000, heat = 0.275 * 1.7415e-4 * Math.sqrt(rho / (nose * s)) * V ** 3 * Math.max(0, 1 - (1005 * T) / (0.5 * V * V + 3e5)), out = m.glow * SB * (T ** 4 - 250 ** 4), dt = Math.min(0.5, 0.05 / Math.max(pull, 1e-3), 0.25 * Math.max(0.05, h / Math.max(0.2, v)));
    const net = (heat - out) * skin * s * s * dt; // joules this step
    if (T < m.melts || net < 0) { const c = kg * m.warm, room = c * (m.melts - T); if (net > room) { T = m.melts; soak = net - room; } else { T = Math.max(250, T + net / c); soak = 0; } } else soak = net;
    if (soak > 0) kg -= soak / m.melt;
    soak = 0; hottest = Math.max(hottest, T);
    // Gravity, drag, and the turning Earth; one midpoint step.
    const acc = (px: number, py: number, pz: number, ux: number, uy: number, uz: number): V3 => { const q = Math.hypot(px, py, pz), g = -MU / q ** 3; return [g * px + OMEGA * OMEGA * px + 2 * OMEGA * uy - pull * ux, g * py + OMEGA * OMEGA * py - 2 * OMEGA * ux - pull * uy, g * pz - pull * uz]; };
    const a = acc(x, y, z, vx, vy, vz), hx = vx + a[0] * dt / 2, hy = vy + a[1] * dt / 2, hz = vz + a[2] * dt / 2, b = acc(x + vx * dt / 2, y + vy * dt / 2, z + vz * dt / 2, hx, hy, hz);
    x += hx * dt; y += hy * dt; z += hz * dt; vx += b[0] * dt; vy += b[1] * dt; vz += b[2] * dt; t += dt;
  }
  const p: V3 = [x, y, z], h = heightOf(p), landed = h <= 0.05 && kg >= gone(part), speed = Math.hypot(vx, vy, vz) * 1000, left = landed ? kg : 0;
  rows.push(t, x, y, z, speed / 1000, T, left / part.kg);
  return { part, path: Float32Array.from(rows), steps: rows.length / ROW, kg: left, hottest, ...toLatLon(p), seconds: t, speed: landed ? speed : 0, joules: landed ? 0.5 * left * speed * speed : 0, gone: landed ? 0 : h, reach: landed ? (0.6 + Math.sqrt(front * size() ** 2)) ** 2 : 0 };
}

/** NASA's line: a hit under 15 joules is unlikely to hurt anyone badly. */
export const HARMFUL = 15;

/** Satellites in one piece usually come apart around here: NASA's standard assumption. */
export const BREAK_KM = 78;

const make = (shape: Part['shape'], solid = false) => (name: string, count: number, kg: number, wide: number, long: number, of: Material): Part => ({ name, kg, wide, long, shape, of, solid, count });
const shell = make('box'), box = make('box', true), tank = make('tube'), tube = make('tube', true), ball = make('ball'), sheet = make('sheet');

/** The Delta II second stage that fell on the US on 22 January 1997. Tanks and pressure balls are from published drawings (Ailor and others, 2005); the rest fills up its 920 kg. */
export const DELTA: Part[] = [tank('Propellant tank', 1, 250, 1.74, 2.4, 'steel'), ball('Large pressure ball', 2, 30.4, 0.59, 0.59, 'titanium'), ball('Small pressure ball', 2, 10, 0.41, 0.41, 'titanium'), tube('Thrust chamber', 1, 45, 0.5, 0.9, 'composite'), sheet('Glass fibre cloth', 1, 0.1, 0.13, 0.15, 'glass'), sheet('Skin panel', 8, 45, 1.2, 1.8, 'aluminium'), box('Bracket', 10, 18.4, 0.3, 0.4, 'aluminium')];

const SATELLITE: Part[] = [
  sheet('Body panel', 6, 38, 1.4, 1.8, 'aluminium'), sheet('Solar panel', 4, 22, 1.5, 2.2, 'aluminium'), box('Electronics box', 12, 16, 0.28, 0.36, 'aluminium'), shell('Payload frame', 1, 148, 0.8, 1.1, 'aluminium'), tank('Launch ring', 1, 40, 0.95, 0.12, 'aluminium'), ball('Fuel tank', 2, 26, 0.75, 0.75, 'titanium'), ball('Pressure tank', 1, 12, 0.42, 0.42, 'titanium'),
  tube('Reaction wheel', 4, 9, 0.3, 0.1, 'steel'), shell('Battery', 2, 55, 0.4, 0.5, 'steel'), tube('Telescope mirror', 1, 60, 0.7, 0.12, 'glass'), tank('Engine', 1, 9, 0.16, 0.35, 'titanium'),
];

/**
 * A typical set of parts for a whole satellite or rocket body of this mass. Real parts lists are rarely public, so shares and materials follow common practice.
 * Bigger objects have more parts. Within that, skins keep their thickness, so panels and tanks grow with the square root of mass and solid parts with the cube root.
 */
export function partsOf(type: 'PAY' | 'R/B', kg: number): Part[] {
  const all = type === 'R/B' ? DELTA.filter((p) => p.of !== 'glass') : SATELLITE, x = kg / all.reduce((s, p) => s + p.kg * p.count, 0), sets = Math.max(1, Math.round(x)), one = x / sets;
  return all.map((p) => { const k = p.solid ? Math.cbrt(one) : Math.sqrt(one); return { ...p, count: p.count * sets, kg: p.kg * one, wide: p.wide * k, long: p.long * k }; });
}

/** What a piece of this size and mass is probably made of. The breakup model gives only size and area for its mass, so this is a guess from how dense that makes it. */
export function guess(size: number, am: number): { part: Part; looks: string } {
  const kg = (0.556945 * size ** 2.0047077) / am, flat = am > 0.12, looks = am > 1 ? 'Insulation foil or plastic film' : am > 0.3 ? 'Thin sheet, such as solar panel' : flat ? 'Aluminium panel' : am > 0.03 ? 'Aluminium part' : am > 0.012 ? 'Titanium or steel part' : 'Solid steel part';
  const of: Material = am > 1 ? 'composite' : am > 0.03 ? 'aluminium' : am > 0.012 ? 'titanium' : 'steel';
  return { looks, part: { name: looks, kg, wide: size * (flat ? 0.7 : 0.6), long: size, of, shape: flat ? 'sheet' : 'box', solid: !flat, count: 1 } };
}

export interface Reentry { whole: Fall; parts: Fall[]; /** Where the parts let go. */ broke: { t: number; p: V3; v: V3; lat: number; lon: number } }

/** Brings a whole object in from `start`: it flies in one piece to about 78 km, then every part falls on its own. */
export function reenter(parts: Part[], start: Start): Reentry {
  if (parts.length === 1 && parts[0].count === 1) { // a loose piece has nothing to come apart: one flight, cut in two where the others break up
    const f = fall(parts[0], start), at = (i: number) => f.path.subarray(i * ROW, i * ROW + ROW); let i = 1; while (i < f.steps - 2 && heightOf(at(i).subarray(1, 4)) > BREAK_KM) i++;
    const a = at(i - 1), b = at(i), p: V3 = [b[1], b[2], b[3]], way = unit([b[1] - a[1], b[2] - a[2], b[3] - a[3]]), rest = f.path.slice(i * ROW); for (let k = 0; k < rest.length; k += ROW) rest[k] -= b[0];
    return { whole: { ...f, path: f.path.slice(0, (i + 1) * ROW), steps: i + 1 }, parts: [{ ...f, path: rest, steps: f.steps - i, seconds: f.seconds - b[0] }], broke: { t: b[0], p, v: way.map((c) => c * b[4]) as V3, ...toLatLon(p) } };
  }
  const kg = parts.reduce((s, p) => s + p.kg * p.count, 0), widest = 2.4 * Math.sqrt(kg / 920), body: Part = { name: 'Whole object', kg, wide: widest * 0.72, long: widest * 1.25, shape: 'tube', of: 'steel', count: 1 };
  const f = fall(body, start), row = (i: number) => f.path.subarray(i * ROW, i * ROW + ROW); let i = 1;
  while (i < f.steps - 1 && heightOf(row(i).subarray(1, 4)) > BREAK_KM) i++;
  const a = row(i - 1), b = row(i), ha = heightOf(a.subarray(1, 4)), hb = heightOf(b.subarray(1, 4)), u = Math.min(1, Math.max(0, (ha - BREAK_KM) / (ha - hb || 1))), p = [1, 2, 3].map((c) => a[c] + (b[c] - a[c]) * u) as V3, way = unit([b[1] - a[1], b[2] - a[2], b[3] - a[3]]), v = way.map((c) => c * (a[4] + (b[4] - a[4]) * u)) as V3;
  return { whole: { ...f, path: f.path.slice(0, i * ROW), steps: i }, parts: parts.map((q) => fall(q, { at: p, v }, 500)), broke: { t: a[0] + (b[0] - a[0]) * u, p, v, ...toLatLon(p) } };
}

/** Distance over the ground, km. */
export function apart(a: { lat: number; lon: number }, b: { lat: number; lon: number }) { return EARTH_KM * Math.acos(Math.min(1, Math.max(-1, dot(toXYZ(a.lat, a.lon), toXYZ(b.lat, b.lon))))); }

/** Brings an object in from its own orbit so that it comes apart over a chosen place, or so that its heaviest surviving part lands there. */
export function aimed(parts: Part[], tilt: number, lat: number, lon: number, northbound: boolean, what: 'breaks' | 'lands'): Reentry {
  const i = tilt * RAD, top = Math.min(tilt, 180 - tilt) - 0.05, reach = Math.max(-top, Math.min(top, lat)), goal = Math.asin(Math.sin(reach * RAD) / Math.sin(i)), along = northbound ? goal : Math.PI - goal, aim = toXYZ(reach, lon);
  let u = along - 0.2, node = lon * RAD - Math.atan2(Math.sin(along) * Math.cos(i), Math.cos(along)), out!: Reentry;
  for (let k = 0; k < 8; k++) {
    const P: V3 = [Math.cos(node), Math.sin(node), 0], Q: V3 = [-Math.sin(node) * Math.cos(i), Math.cos(node) * Math.cos(i), Math.sin(i)], up = P.map((p, c) => p * Math.cos(u) + Q[c] * Math.sin(u)) as V3, way = P.map((p, c) => -p * Math.sin(u) + Q[c] * Math.cos(u)), r = sea(up) + 92, at = up.map((c) => c * r) as V3;
    // 7.84 km/s is orbital speed at this height, dipping 0.4 degrees. Speed over the ground is less by the Earth's own turning.
    out = reenter(parts, { at, v: [7.84 * way[0] - 0.055 * up[0] + OMEGA * at[1], 7.84 * way[1] - 0.055 * up[1] - OMEGA * at[0], 7.84 * way[2] - 0.055 * up[2]] });
    const landed = out.parts.filter((p) => p.kg > 0).sort((a, b) => b.kg - a.kg)[0], hit = what === 'breaks' || !landed ? out.broke : landed, h = toXYZ(hit.lat, hit.lon), off = aim.map((x, c) => x - h[c]);
    if (Math.hypot(...off) < 3e-4) break;
    // Two ways to move the landing point: start further along the orbit, or turn the orbit around the Earth. Find the mix that closes the gap. The small extra term keeps it steady where both point the same way.
    const a = cross(cross(P, Q), h), b: V3 = [-h[1], h[0], 0], aa = dot(a, a) + 1e-3, bb = dot(b, b) + 1e-3, ab = dot(a, b), oa = dot(off, a), ob = dot(off, b), det = aa * bb - ab * ab;
    u += (oa * bb - ob * ab) / det; node += (ob * aa - oa * ab) / det;
  }
  return out;
}
