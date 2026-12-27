// Repeats NASA's 2006 experiment with our engine: everything in orbit at the end of 2004, no launches, nobody steering, 200 years.
// Liou and Johnson, "Risks in Space from Orbiting Debris", Science 311. Run: node job/check-chain.ts [runs] [first seed]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chain } from '../shared/chain.ts';
import { heightLeft } from '../shared/history.ts';
import { readLeo } from '../shared/leo.ts';
import { splitCsv } from './catalog.ts';
import { buildLeo } from './leo.ts';

const day = '2004-12-31', body = readFileSync(join(import.meta.dirname, 'cache/satcat.csv'), 'utf8'), [head, ...lines] = body.trim().split(/\r?\n/), k = Object.fromEntries(splitCsv(head).map((n, i) => [n, i]));
// SATCAT dates debris by its parent's launch, so leave out pieces of what broke up later: every launch that gained 40 or more numbered pieces after 2004 in one go.
const rows = lines.map(splitCsv), last = Math.max(...rows.filter((r) => r[k.OBJECT_TYPE] !== 'DEB' && r[k.LAUNCH_DATE] <= day && r[k.LAUNCH_DATE] > '2004-11' && +r[k.NORAD_CAT_ID] < 30000).map((r) => +r[k.NORAD_CAT_ID])), fell = new Map(rows.map((r) => [+r[k.NORAD_CAT_ID], r[k.DECAY_DATE]]));
const late = new Map<string, number>(); for (const r of rows) if (r[k.OBJECT_TYPE] === 'DEB' && r[k.LAUNCH_DATE] <= day && +r[k.NORAD_CAT_ID] > last) late.set(r[k.OBJECT_ID].slice(0, 8), (late.get(r[k.OBJECT_ID].slice(0, 8)) ?? 0) + 1);
const launch = new Map(rows.map((r) => [+r[k.NORAD_CAT_ID], r[k.OBJECT_ID].slice(0, 8)]));
const file = buildLeo(body, day), all0 = file.rows.length; file.rows = file.rows.filter((r) => r[0] <= last || (late.get(launch.get(r[0])!) ?? 0) < 40);
if (process.argv[4]) console.log('last', last, 'all', all0, 'kept', file.rows.length, 'by number only', file.rows.filter((r) => r[0] <= last).length, JSON.stringify([...late].sort((a, b) => b[1] - a[1]).slice(0, 14)));
// Only the last orbit of what has fallen since is listed. Work its height back from how long it had left.
for (const r of file.rows) { const d = fell.get(r[0]); if (d) { const h = heightLeft((Date.parse(d) - Date.parse(day)) / 864e5); r[2] = Math.max(r[2], h); r[3] = Math.max(r[3], h); } }
if (process.argv[4]) { // what really happened to that debris, against our drag model alone
  const o = readLeo(file), real = (y: string) => file.rows.filter((r) => r[6] === 2 && (!fell.get(r[0]) || fell.get(r[0])! > y)).length, q = chain(o, { years: 22, launches: false, dodge: 0, tidy: 0, remove: 0, strikes: 0, silent: true, first: 0 }, 1), deb = [0, 5, 10, 15, 21].map((y) => { let n = 0; for (let i = 0; i < o.n; i++) if (o.type[i] === 2 && q.record.gone[i] > y * 365.25) n++; return n; });
  console.log('debris still up, real', [2005, 2010, 2015, 2020, 2026].map((y) => real(y + '-01-01')).join(' '), 'ours', deb.join(' '));
}
const leo = readLeo(file), runs = +(process.argv[2] ?? 4), first = +(process.argv[3] ?? 1);
for (let s = first; s < first + runs; s++) {
  const q = chain(leo, { years: 200, launches: false, dodge: 0, tidy: 0, remove: 0, strikes: 0, silent: true, first: 0 }, s), whole = q.crashes.filter((c) => c.whole), all = (y: number) => q.counts.reduce((n, c) => n + c[y], 0);
  const red = (y: number) => [36, 37, 38, 39].reduce((n, s) => { const lo = 6378.137 + s * 25 - 0; return n + q.density[y * 80 + s] * (4 / 3) * Math.PI * ((lo + 25) ** 3 - lo ** 3); }, 0);
  console.log(JSON.stringify({ seed: s, start: leo.n, crashes: q.crashes.length, whole: whole.length, redWhole: whole.filter((c) => c.alt > 900 && c.alt < 1000).length, up: [0, 50, 100, 150, 200].map((y) => Math.round(all(y))), made: Math.round(q.counts[3][200]), old: Math.round(q.counts[2][200]), intact: [0, 200].map((y) => Math.round(q.counts[1][y])), red: [0, 200].map((y) => Math.round(red(y))) }));
}
