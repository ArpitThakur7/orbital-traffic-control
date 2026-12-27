import { areaToMass, dice } from './breakup.ts';
import { DAY, YEAR, sink } from './decay.ts';
import { EARTH_KM } from './orbit.ts';

/** Everything SATCAT still lists in low orbit. The live catalog leaves out most dead rocket stages and satellites, and those are what a chain reaction feeds on. */
export interface LeoFile { at: string; names: string[]; /** id, place in names, lowest km, highest km, tilt in degrees, radar size in m2 (0: not listed), type (0 satellite, 1 rocket body, 2 debris), working (0 or 1) */ rows: number[][] }

// Mass in orbit in kg, from public sources and rounded: stages empty, satellites at launch or dry. The first match wins.
const STAGES: [string, number][] = [['SL-16', 9000], ['SL-8', 1435], ['SL-14', 1410], ['SL-3', 1440], ['SL-4', 2400], ['SL-6', 1100], ['SL-12', 2440], ['SL-19', 1600], ['SL-24', 2360], ['BREEZE-KM', 1600], ['BREEZE-M', 2400], ['FREGAT', 1000], ['BLOCK DM', 3000], ['CZ-4', 1000], ['CZ-2C', 4000], ['CZ-2D', 4000], ['CZ-6A', 5800], ['CZ-7', 6000], ['CZ-8', 5500], ['CZ-12', 6000], ['CZ-3', 2740], ['CZ-5B', 21600], ['H-2', 3000], ['PSLV', 920], ['GSLV', 2500], ['ARIANE 5', 2700], ['ARIANE', 1760], ['DELTA 1', 800], ['DELTA 2', 920], ['DELTA 4', 2850], ['FALCON 9', 4500], ['ATLAS', 2000], ['TITAN', 2900], ['THOR BURNER', 120], ['THOR ABLESTAR', 600], ['THOR', 700], ['IUS', 1100], ['PEGASUS', 160], ['SCOUT', 25], ['MINOTAUR', 160], ['ELECTRON', 40], ['DIAMANT', 70]];
const SATELLITES: [string, number][] = [['HST', 11110], ['STARLINK', 575], ['ONEWEB', 148], ['KUIPER', 570], ['QIANFAN', 300], ['HULIANWANG', 500], ['IRIDIUM', 860], ['FLOCK', 5], ['LEMUR', 5], ['GLOBALSTAR', 600], ['ORBCOMM', 172], ['GONETS', 280], ['ENVISAT', 7800], ['LANDSAT', 2700], ['SENTINEL-1', 2300], ['SENTINEL-2', 1130], ['METOP', 4090], ['NOAA 2', 2300], ['NOAA', 1450], ['DMSP', 1200], ['ICEYE', 100], ['GEESAT', 130], ['HAWK', 30], ['JILIN', 100], ['SKYSAT', 110], ['TIANQI', 50], ['KINEIS', 30], ['CENTISPACE', 100], ['SHERPA', 200]];
const find = (list: [string, number][], name: string) => list.find(([n]) => name.startsWith(n))?.[1];

/** NASA's rule of thumb for whole objects, which get less dense as they get bigger: width in metres to kg, and back. */
const heft = (metres: number) => 48.5 * metres ** 2.26, width = (kg: number) => (kg / 48.5) ** (1 / 2.26);
/** Mass of a whole object: the published figure for its series, or a guess from its radar size, or a typical one. */
export const kgOf = (name: string, type: 'PAY' | 'R/B', rcs = 0) => find(type === 'R/B' ? STAGES : SATELLITES, name) ?? (rcs > 0 ? Math.max(1, heft(Math.sqrt((4 * rcs) / Math.PI))) : type === 'R/B' ? 2000 : 500);

/**
 * Area over mass for a piece that has been up for decades. Light pieces sink fast, so few of them are left at any height:
 * keep a draw with odds equal to how long it would stay near this height, out of the 25 years a typical piece has been up.
 */
function settled(metres: number, low: number, high: number, d: ReturnType<typeof dice>) {
  let am = areaToMass(metres, 'PAY', d); const a = EARTH_KM + (low + high) / 2, e = (high - low) / (2 * a), room = Math.min(60, Math.max(5, low - 130));
  for (let k = 0; k < 40; k++) { const o = { a, e }, t = 30 * DAY; if (sink(o, 0, am, 0, t, 2015) === Infinity) { const years = ((room / Math.max(1e-9, a - o.a)) * t) / YEAR; if (d.next() < years / 25) return am; } am = Math.min(am, areaToMass(metres, 'PAY', d)); }
  return am;
}

/** Space stations and what visits them. People are aboard, so no simulation here crashes them. */
export const STATION = /\bISS\b|^CSS\b|SOYUZ|SHENZHOU|TIANZHOU|DRAGON|PROGRESS|CYGNUS|STARLINER|HTV/i;

export interface Leo { n: number; at: number; names: string[]; id: Uint32Array; name: Uint32Array; low: Float32Array; high: Float32Array; tilt: Float32Array; type: Uint8Array; works: Uint8Array; kg: Float32Array; /** metres */ size: Float32Array; am: Float32Array }

export function readLeo(f: LeoFile): Leo {
  const rows = f.rows.filter((r) => r[6] !== 0 || !STATION.test(f.names[r[1]])), n = rows.length, f32 = () => new Float32Array(n), d = dice(7), o: Leo = { n, at: Date.parse(f.at), names: f.names, id: new Uint32Array(n), name: new Uint32Array(n), low: f32(), high: f32(), tilt: f32(), type: new Uint8Array(n), works: new Uint8Array(n), kg: f32(), size: f32(), am: f32() };
  rows.forEach(([id, name, low, high, tilt, rcs, type, works], i) => {
    o.id[i] = id; o.name[i] = name; o.low[i] = low; o.high[i] = high; o.tilt[i] = (tilt * Math.PI) / 180; o.type[i] = type; o.works[i] = works;
    if (type === 2) { const L = Math.min(3, Math.max(0.1, rcs ? Math.sqrt((4 * rcs) / Math.PI) : 0.12)), am = settled(L, low, high, d); o.size[i] = L; o.am[i] = am; o.kg[i] = (0.556945 * L ** 2.0047077) / am; }
    else { const kg = kgOf(f.names[name], type ? 'R/B' : 'PAY', rcs), L = width(kg); o.kg[i] = kg; o.size[i] = L; o.am[i] = (0.556945 * L ** 2.0047077) / kg; }
  });
  return o;
}
