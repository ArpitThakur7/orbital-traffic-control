import type { LeoFile } from '../shared/leo.ts';
import { splitCsv } from './catalog.ts';

const TYPE: Record<string, number> = { PAY: 0, 'R/B': 1 };

/** Everything in SATCAT that comes below 2,000 km and was in orbit on a day. Orbits are the last ones listed. */
export function buildLeo(body: string, day: string): LeoFile {
  const [head, ...lines] = body.trim().split(/\r?\n/), k = Object.fromEntries(splitCsv(head).map((n, i) => [n, i])), places = new Map<string, number>(), rows: number[][] = [];
  for (const r of lines.map(splitCsv)) {
    if (r[k.ORBIT_CENTER] !== 'EA' || !r[k.PERIGEE] || +r[k.PERIGEE] >= 2000 || +r[k.PERIGEE] < 100 || r[k.LAUNCH_DATE] > day || (r[k.DECAY_DATE] && r[k.DECAY_DATE] <= day)) continue;
    const name = r[k.OBJECT_NAME].replace(/\s*\(.*\)/, ''); if (!places.has(name)) places.set(name, places.size);
    rows.push([+r[k.NORAD_CAT_ID], places.get(name)!, +r[k.PERIGEE], +r[k.APOGEE], +r[k.INCLINATION], +r[k.RCS] || 0, TYPE[r[k.OBJECT_TYPE]] ?? 2, +(r[k.OBJECT_TYPE] === 'PAY' && '+PBSX'.includes(r[k.OPS_STATUS_CODE] || '-'))]);
  }
  return { at: day, names: [...places.keys()], rows };
}
