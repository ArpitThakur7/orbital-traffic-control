/**
 * What an asteroid does to the Earth. Equations from Collins, Melosh and Marcus (2005), "Earth Impact Effects Program"; numbers in brackets are theirs.
 * SI units unless a name says km or kms.
 */
const H = 8000, CD = 2, G = 9.81, MT = 4.184e15, RAD = Math.PI / 180, PANCAKE = 7;

export interface Rock { /** metres */ wide: number; /** kg/m3 */ density: number; kms: number; /** Degrees above level. */ angle: number }
export const KINDS: [string, number][] = [['Loose ice, like a comet', 1000], ['Stone', 3000], ['Iron', 7800]];
export const massOfRock = (r: Rock) => (Math.PI / 6) * r.density * r.wide ** 3;

export interface Strike {
  kg: number; /** Megatons of TNT on arrival. */ mt: number; /** Megatons released low enough or on the ground. */ blastMt: number;
  /** Height it starts to break up, km. 0 if it holds. */ cracks: number; /** Height it bursts, km. 0 if it reaches the ground. */ burst: number; /** Speed at the burst or the ground, km/s. */ hits: number;
  /** Rim to rim and depth, km. 0 without a crater. */ crater: number; depth: number; transient: number; sea: boolean;
  /** km */ fireball: number; quake: number; /** Speed (km/s) and width (times its own) at a height in km. */ at(km: number): { kms: number; spread: number };
}

export function strike(r: Rock, sea = false): Strike {
  const sin = Math.sin(r.angle * RAD), v0 = r.kms * 1000, kg = massOfRock(r), air = (z: number) => Math.exp(-z / H), whole = (z: number, from = v0) => from * Math.exp((-3 * air(z) * CD * H) / (4 * r.density * r.wide * sin)); // [8]
  const tough = 10 ** (2.107 + 0.0624 * Math.sqrt(r.density)), f = (4.07 * CD * H * tough) / (r.density * r.wide * v0 * v0 * sin); // [9, 12]
  const z1 = f < 1 ? Math.max(0, -H * (Math.log(tough / (v0 * v0)) + 1.308 - 0.314 * f - 1.303 * Math.sqrt(1 - f))) : 0; // [11]
  const l = r.wide * sin * Math.sqrt(r.density / (CD * air(z1))), spread = (z: number) => (z >= z1 ? 1 : Math.sqrt(1 + ((2 * H) / l) ** 2 * (Math.exp((z1 - z) / (2 * H)) - 1) ** 2)); // [16, 15]
  const burst = z1 > 0 ? Math.max(0, z1 - 2 * H * Math.log(1 + (l / (2 * H)) * Math.sqrt(PANCAKE ** 2 - 1))) : 0; // [18]
  const speed = (z: number) => { if (z >= z1) return whole(z); let sum = 0; const n = 200, dz = (z1 - z) / n; for (let i = 0; i < n; i++) { const q = z + (i + 0.5) * dz; sum += air(q) * spread(q) ** 2 * dz; } return whole(z1) * Math.exp((-0.75 * CD * sum) / (r.density * r.wide * sin)); }; // [17], added up in slices
  const slowest = Math.sqrt((4 * r.density * r.wide * G) / (3 * CD)), hits = Math.min(v0, Math.max(speed(burst), burst ? 0 : slowest)), energy = 0.5 * kg * hits * hits;
  const tc = burst ? 0 : (sea ? 1.365 : 1.161) * (r.density / (sea ? 1000 : 2500)) ** (1 / 3) * r.wide ** 0.78 * hits ** 0.44 * G ** -0.22 * sin ** (1 / 3), t = tc / 1000; // [21]
  const crater = t < 2.56 ? 1.25 * t : (1.17 * t ** 1.13) / 3.2 ** 0.13, simple = t < 2.56; // [22, 27]
  const total = 0.5 * kg * v0 * v0, blast = burst ? total : energy;
  const rim = crater ? (0.07 * t ** 4) / crater ** 3 : 0, lens = crater ? (2.8 * 0.032 * crater ** 3 * (t / (2 * Math.SQRT2) + rim)) / (t / (2 * Math.SQRT2) * crater ** 2) : 0; // [48, 24]
  return { kg, mt: total / MT, blastMt: blast / MT, cracks: z1 / 1000, burst: burst / 1000, hits: hits / 1000, crater, depth: !crater ? 0 : simple ? t / (2 * Math.SQRT2) + rim - lens : 0.4 * crater ** 0.3, transient: t, sea, fireball: (0.002 * blast ** (1 / 3)) / 1000, quake: burst ? 0 : 0.67 * Math.log10(energy) - 5.87, at: (km) => ({ kms: speed(km * 1000) / 1000, spread: Math.min(PANCAKE, spread(km * 1000)) }) };
}

/** Pressure of the blast wave above normal (Pa) at a distance over the ground, in km. [54 to 58] */
export function pressure(s: Pick<Strike, 'blastMt' | 'burst'>, km: number) {
  const k = Math.cbrt(s.blastMt * 1000), r = Math.max(1, (km * 1000) / k), z = (s.burst * 1000) / k, wave = (d: number, x: number) => ((75000 * x) / (4 * d)) * (1 + 3 * (x / d) ** 1.3);
  // Their fit stops at bursts of 550 m for 1 kiloton. Above that, use the straight-line distance: the two agree within 4% where they meet.
  if (z >= 550) return wave(Math.hypot(r, z), 290);
  if (z > 0 && r < (550 * z) / (1.2 * (550 - z))) return 3.14e11 * z ** -2.6 * Math.exp(-34.87 * z ** -1.73 * r);
  return wave(r, 289 + 0.65 * z);
}
/** Heat on skin or wood facing the fireball, J/m2, allowing for the part of the fireball below the horizon. [32, 34, 36] */
export function heat(s: Pick<Strike, 'blastMt' | 'burst' | 'hits' | 'fireball'>, km: number) {
  if (!s.burst && s.hits < 15) return 0; // slower than this, little rock turns to glowing vapour
  const far = Math.hypot(km, s.burst) * 1000, h = (1 - Math.cos(Math.min(Math.PI / 2, km / 6371))) * 6371 / Math.max(1e-9, s.fireball + 2 * s.burst), d = h >= 1 ? 0 : Math.acos(h), seen = (2 / Math.PI) * (d - h * Math.sin(d));
  return (seen * 0.003 * s.blastMt * MT) / (2 * Math.PI * far * far);
}
/** The farthest distance (km) where a falling-off effect is still at least this strong. */
function reach(f: (km: number) => number, at: number) { let lo = 0.001, hi = 20000; if (f(lo) < at) return 0; for (let i = 0; i < 60; i++) { const m = Math.sqrt(lo * hi); if (f(m) >= at) lo = m; else hi = m; } return lo; }

export interface Zone { key: 'crater' | 'flat' | 'homes' | 'burns' | 'glass' | 'rattle'; label: string; what: string; km: number }
/** Rings of harm, smallest effect last. Pressures and burns from Glasstone and Dolan (1977), as the paper lists them. Empty rings are left out. */
export function zones(s: Strike): Zone[] {
  const p = (at: number) => reach((km) => pressure(s, km), at), all: Zone[] = [
    { key: 'crater', label: s.sea ? 'Hole in the sea' : 'Crater', what: s.sea ? 'The sea is thrown aside, then falls back.' : 'Nothing is left.', km: s.crater / 2 },
    { key: 'flat', label: 'Buildings flattened', what: 'Brick and concrete blocks collapse.', km: p(42600) },
    { key: 'homes', label: 'Homes destroyed', what: 'Wooden houses collapse almost completely.', km: p(26800) },
    { key: 'burns', label: 'Severe burns', what: 'Bare skin in view of the fireball is badly burned.', km: reach((km) => heat(s, km), 0.42e6 * s.blastMt ** (1 / 6)) },
    { key: 'glass', label: 'Windows blown in', what: 'Flying glass causes most injuries.', km: p(6900) },
    { key: 'rattle', label: 'Some windows break', what: 'About as far as damage went at Chelyabinsk.', km: p(1000) },
  ];
  return all.filter((z) => z.km > 0.01).map((z) => ({ ...z, km: Math.min(z.km, 20000) }));
}
/** Years between impacts of at least this energy somewhere on Earth, on average. [3] */
export const every = (mt: number) => 109 * mt ** 0.78;
/** Speed of the wind behind the blast, m/s. [59] */
export const gust = (pa: number) => ((5 * pa) / 7e5) * (330 / Math.sqrt(1 + (6 * pa) / 7e5));

export interface Known { key: string; name: string; when: string; rock: Rock; lat: number; lon: number; /** Where it came from: heading it flew, degrees from north. */ heading: number; sea?: boolean; fact: string }
export const EVENTS: Known[] = [
  { key: 'chelyabinsk', name: 'Chelyabinsk', when: '2013', rock: { wide: 19, density: 3300, kms: 19, angle: 18 }, lat: 54.8, lon: 61.1, heading: 283, fact: 'About 1,500 people were hurt, most by broken glass.' },
  { key: 'tunguska', name: 'Tunguska', when: '1908', rock: { wide: 60, density: 2500, kms: 16, angle: 40 }, lat: 60.89, lon: 101.89, heading: 290, fact: 'It flattened about 2,150 sq km of forest.' },
  { key: 'meteor-crater', name: 'Meteor Crater, Arizona', when: '50,000 years ago', rock: { wide: 50, density: 7800, kms: 12.8, angle: 60 }, lat: 35.027, lon: -111.022, heading: 200, fact: 'The real crater is 1.2 km wide.' },
  { key: 'chicxulub', name: 'The dinosaur killer', when: '66 million years ago', rock: { wide: 12000, density: 2700, kms: 20, angle: 60 }, lat: 21.4, lon: -89.5, heading: 225, fact: 'The real crater is about 180 km wide.' },
];
