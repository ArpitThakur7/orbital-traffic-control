import type { SatRec } from 'satellite.js';
import { FORMATION_KMS, maxProbability, radius, state, type ConjunctionFile, type EventRow } from '../shared/encounter.ts';
import { first, works, type SpaceObject } from '../shared/types.ts';
import type { Hit } from './screener.ts';

const LISTED = 2000, BAND_KM = 100, BANDS = 20, GROUPS = 8;
/** Catch-all names that many unrelated objects share. */
const GENERIC = new Set(['COSMOS', 'OBJECT', 'TBA', 'USA']);


/** Our rule: both are working satellites with the same owner and the same series name, so one operator flies both. */
export const sameFleet = (a: SpaceObject, b: SpaceObject) =>
  a.type === 'PAY' && b.type === 'PAY' && works(a) && works(b) && a.owner === b.owner && first(a) === first(b) && !GENERIC.has(first(a));

function groupNames(objects: SpaceObject[]) {
  const key = (o: SpaceObject) => first(o) + o.type, size = new Map<string, number>(), title = (s: string) => s[0] + s.slice(1).toLowerCase();
  for (const o of objects) size.set(key(o), (size.get(key(o)) ?? 0) + 1);
  return objects.map((o) => {
    const big = size.get(key(o))! >= 100;
    if (o.type === 'R/B') return 'Rocket bodies';
    if (o.type === 'DEB') return big ? `${title(first(o))} debris` : 'Other debris';
    return big && !GENERIC.has(first(o)) ? title(first(o)) : 'Other satellites';
  });
}

export function summarise(objects: SpaceObject[], recs: SatRec[], hits: Hit[], meta: Pick<ConjunctionFile, 'screenedAt' | 'catalogAt' | 'from' | 'to'>): ConjunctionFile {
  const totals = { all: hits.length, formation: 0, sameFleet: 0, listed: 0, under1km: 0, under100m: 0 }, bands = Array<number>(BANDS).fill(0), names = groupNames(objects), listed: Hit[] = [];
  for (const h of hits) {
    if (h[4] < FORMATION_KMS) { totals.formation++; continue; }
    if (sameFleet(objects[h[0]], objects[h[1]])) { totals.sameFleet++; continue; }
    listed.push(h);
    if (h[3] < 1) totals.under1km++;
    if (h[3] < 0.1) totals.under100m++;
    const b = Math.floor(h[5] / BAND_KM);
    if (b >= 0 && b < BANDS) bands[b]++;
  }
  totals.listed = listed.length;

  const involved = new Map<string, number>();
  for (const h of listed) for (const i of [h[0], h[1]]) involved.set(names[i], (involved.get(names[i]) ?? 0) + 1);
  const groups = [...involved].sort((a, b) => b[1] - a[1]).map(([g]) => g);
  if (groups.length > GROUPS) groups.splice(GROUPS - 1, Infinity, 'Everything else');
  const at = (i: number) => { const k = groups.indexOf(names[i]); return k < 0 ? groups.length - 1 : k; };
  const matrix = groups.map(() => Array<number>(groups.length).fill(0));
  for (const h of listed) { const a = at(h[0]), b = at(h[1]); matrix[a][b]++; if (a !== b) matrix[b][a]++; }

  const events = listed.sort((x, y) => x[3] - y[3]).slice(0, LISTED).map(([i, m, t, d, v, alt]): EventRow => {
    const swap = objects[i].type !== 'PAY' && objects[m].type === 'PAY', [a, b] = swap ? [m, i] : [i, m]; // a satellite leads its pair
    const p = maxProbability(state(recs[a], t)!, state(recs[b], t)!, radius(objects[a].name) + radius(objects[b].name));
    return [objects[a].id, objects[b].id, +t.toFixed(1), +d.toFixed(5), +v.toFixed(4), +alt.toFixed(1), +p.toPrecision(3)];
  });
  return { ...meta, objects: objects.length, totals, bands, groups, matrix, events };
}
