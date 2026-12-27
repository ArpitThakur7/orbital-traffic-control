import type { SatRec } from 'satellite.js';
import { FORMATION_KMS, closest, maxProbability, radius, state, type AccuracyFile } from '../shared/encounter.ts';
import type { SpaceObject } from '../shared/types.ts';
import type { Hit } from './screener.ts';

const JD_UNIX = 2440587.5, DAY = 86400e3;

export function parseSocrates(body: string) {
  const [head, ...lines] = body.trim().split(/\r?\n/), names = head.split(','), at = (k: string) => { const i = names.indexOf(k); if (i < 0) throw new Error(`no ${k} column`); return i; };
  const [a, an, aAge, b, bn, bAge, t, d, v, p] = ['NORAD_CAT_ID_1', 'OBJECT_NAME_1', 'DSE_1', 'NORAD_CAT_ID_2', 'OBJECT_NAME_2', 'DSE_2', 'TCA', 'TCA_RANGE', 'TCA_RELATIVE_SPEED', 'MAX_PROB'].map(at);
  if (lines.length < 1 || lines.at(-1)!.split(',').length !== names.length) throw new Error('close-approach list is cut off');
  return lines.map((l) => { const r = l.split(','); return { a: +r[a], an: r[an], aAge: +r[aAge], b: +r[b], bn: r[bn], bAge: +r[bAge], t: Date.parse(r[t].replace(' ', 'T') + 'Z'), d: +r[d], v: +r[v], p: +r[p] }; });
}

const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
const spread = (list: number[]) => { list.sort((x, y) => x - y); return { p50: +quantile(list, 0.5).toPrecision(3), p99: +quantile(list, 0.99).toPrecision(3) }; };

/**
 * Marks our screening against CelesTrak's. Only pairs where both sides used the very same orbit data are a fair test.
 * The other pairs, re-measured since, show how far predictions move: the honest size of the uncertainty.
 */
export function grade(objects: SpaceObject[], recs: SatRec[], hits: Hit[], theirs: ReturnType<typeof parseSocrates>, from: number, to: number, at: string, theirsAt: string, before?: AccuracyFile): AccuracyFile {
  const index = new Map(objects.map((o, i) => [o.id, i])), key = (i: number, j: number) => (i < j ? `${i},${j}` : `${j},${i}`), ours = new Map<string, Hit[]>();
  for (const h of hits) { const k = key(h[0], h[1]); if (ours.has(k)) ours.get(k)!.push(h); else ours.set(k, [h]); }
  const start = theirs.reduce((m, r) => Math.min(m, r.t), Infinity), distance: number[] = [], time: number[] = [], prob: number[] = [], drift: number[][] = [], missed: AccuracyFile['missed'] = [];
  let compared = 0, found = 0, formation = 0;
  for (const r of theirs) {
    const i = index.get(r.a), j = index.get(r.b);
    if (i === undefined || j === undefined) continue;
    const age = (k: number) => r.t / DAY + JD_UNIX - recs[k].jdsatepoch, same = Math.abs(age(i) - r.aAge) < 0.0011 && Math.abs(age(j) - r.bAge) < 0.0011;
    if (!same) {
      const c = r.v < 0.5 ? null : closest(recs[i], recs[j], r.t - 60e3, r.t + 60e3);
      if (c) (drift[Math.floor((r.t - start) / DAY)] ??= []).push(Math.abs(c.d - r.d));
      continue;
    }
    if (r.t < from + 2000 || r.t > to - 2000) continue;
    if (r.v < FORMATION_KMS) { formation++; continue; }
    compared++;
    const h = ours.get(key(i, j))?.find((x) => Math.abs(x[2] - r.t) < 2000);
    if (!h) { missed.push({ a: r.an, b: r.bn, t: r.t, d: r.d, v: r.v }); continue; }
    found++;
    distance.push(Math.abs(h[3] - r.d) * 1000); time.push(Math.abs(h[2] - r.t));
    // Their distances are rounded to a metre, which swamps the comparison for very near misses.
    if (r.d > 0.3) prob.push(Math.abs(maxProbability(state(recs[i], h[2])!, state(recs[j], h[2])!, radius(objects[i].name) + radius(objects[j].name)) / r.p - 1));
  }
  if (!compared) throw new Error('no pairs share the same orbit data, so there is nothing to grade');
  const edges = [0.1, 0.2, 0.3, 0.4, 0.5, 1, Infinity], run = { at, compared, found };
  return {
    ...run, theirsAt, from: Math.max(from, start), to: Math.min(to, theirs.reduce((m, r) => Math.max(m, r.t), 0)), formation,
    distanceM: spread(distance), timeMs: spread(time), probability: spread(prob),
    differences: edges.map((upTo, k) => ({ upTo: upTo === Infinity ? -1 : upTo, n: distance.filter((d) => d <= upTo && d > (edges[k - 1] ?? -1)).length })),
    drift: Array.from(drift, (l, day) => { const s = (l ?? []).sort((x, y) => x - y); return { day, n: s.length, median: +quantile(s, 0.5).toPrecision(3), p90: +quantile(s, 0.9).toPrecision(3) }; }).filter((x) => x.n >= 100),
    missed: missed.slice(0, 20),
    history: [...(before?.history ?? []).filter((x) => x.at !== at), run].slice(-200),
  };
}
