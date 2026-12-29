// Fetches where the Sun, planets and Moon are, and how hard they pull, from NASA JPL. Writes public/worlds/solar.json, and later positions to check the engine against in tests/data/solar-check.json.
import { join } from 'node:path';
import type { V3 } from '../shared/sim.ts';
import { fetchOnce, save } from './fetch.ts';

/** JPL's numbers. From Mars outward each planet stands for itself and its moons together, until M2 adds the moons. */
const BODIES: [id: number, name: string][] = [[10, 'Sun'], [199, 'Mercury'], [299, 'Venus'], [399, 'Earth'], [301, 'Moon'], [4, 'Mars'], [5, 'Jupiter'], [6, 'Saturn'], [7, 'Uranus'], [8, 'Neptune'], [9, 'Pluto']];
/** The start, 30 days on and a year on, as Julian dates (TDB). The first is 1 January 2027. */
const DAYS = [2461406.5, 2461436.5, 2461771.5], KEEP = 365 * 86400e3;

export interface Solar { /** Julian date, TDB */ start: number; bodies: { name: string; /** m3/s2 */ gm: number; at: V3; v: V3 }[] }
export interface Check { days: number; at: Record<string, V3> }

/** The rows of a Horizons table: day, place (m), speed (m/s). */
export function parseVectors(body: string) {
  if (!body.includes('ICRF')) throw new Error('Horizons did not answer in the axes we asked for');
  const rows = body.slice(body.indexOf('$$SOE') + 5, body.indexOf('$$EOE')).trim().split('\n').map((l) => { const c = l.split(','), n = c.slice(2, 8).map((x) => +x * 1000); return { day: +c[0], at: n.slice(0, 3) as V3, v: n.slice(3) as V3 }; });
  if (rows.length !== DAYS.length || rows.some((r, i) => r.day !== DAYS[i] || r.at.length + r.v.length !== 6 || ![...r.at, ...r.v].every(Number.isFinite))) throw new Error('Horizons sent a table we can’t read');
  return rows;
}
/** Pull strengths (m3/s2) from JPL's DE440 constants. */
export function parsePull(body: string) {
  return new Map(BODIES.map(([id, name]) => { const gm = +(body.match(new RegExp(`BODY${id}_GM\\s*=\\s*\\(\\s*([\\d.EeDd+-]+)`))?.[1].replace(/d/i, 'e') ?? NaN) * 1e9; if (!(gm > 0)) throw new Error(`no pull strength for ${name}`); return [id, gm]; }));
}

if (import.meta.main) {
  const root = join(import.meta.dirname, '..'), cache = (f: string) => join(root, 'job/cache/solar', f);
  try {
    const pull = (await fetchOnce('https://naif.jpl.nasa.gov/pub/naif/generic_kernels/pck/gm_de440.tpc', cache('gm_de440.tpc'), KEEP, parsePull)).data, solar: Solar = { start: DAYS[0], bodies: [] }, checks: Check[] = DAYS.slice(1).map((d) => ({ days: d - DAYS[0], at: {} }));
    for (const [id, name] of BODIES) { // one at a time, as JPL asks
      const { data } = await fetchOnce(`https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND='${id}'&OBJ_DATA='NO'&EPHEM_TYPE='VECTORS'&CENTER='@0'&REF_PLANE='FRAME'&OUT_UNITS='KM-S'&TLIST='${DAYS}'&VEC_TABLE='2'&CSV_FORMAT='YES'`, cache(`${id}.txt`), KEEP, parseVectors);
      solar.bodies.push({ name, gm: pull.get(id)!, at: data[0].at, v: data[0].v }); checks.forEach((c, i) => { c.at[name] = data[i + 1].at; });
    }
    save(join(root, 'public/worlds/solar.json'), JSON.stringify(solar)); save(join(root, 'tests/data/solar-check.json'), JSON.stringify(checks));
    console.log(`${solar.bodies.length} bodies, starting ${DAYS[0]}`);
  } catch (e) { console.error(`Stopped: ${(e as Error).message}. The last good files are unchanged.`); process.exit(1); }
}
