// Screens the published catalog for close approaches over the next 7 days, then marks the result against CelesTrak's list.
import { existsSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { AccuracyFile } from '../shared/encounter.ts';
import { toRecord } from '../shared/orbit.ts';
import { readCatalog, type CatalogFile } from '../shared/types.ts';
import { fetchOnce, save } from './fetch.ts';
import { grade, parseSocrates } from './grade.ts';
import type { Hit } from './screener.ts';
import { summarise } from './summary.ts';

const HOUR = 3600e3, DAYS = 7, root = join(import.meta.dirname, '..'), out = (f: string) => join(root, 'public/data', f);

const file = out('catalog.json'), catalog: CatalogFile = JSON.parse(readFileSync(file, 'utf8')), objects = readCatalog(catalog), recs = objects.map(toRecord);
const from = Math.floor(Date.now() / HOUR) * HOUR, to = from + DAYS * 24 * HOUR, parts = Math.max(1, Math.min(16, availableParallelism())), size = Math.ceil((to - from) / parts / 10e3) * 10e3, began = Date.now();
const hits = (await Promise.all(Array.from({ length: parts }, (_, i) => new Promise<Hit[]>((done, fail) =>
  new Worker(new URL('./screen-worker.ts', import.meta.url), { workerData: { file, from: from + i * size, to: Math.min(to, from + (i + 1) * size) } }).once('message', done).once('error', fail))))).flat();
const at = new Date().toISOString(), result = summarise(objects, recs, hits, { screenedAt: at, catalogAt: catalog.fetchedAt, from, to });
save(out('conjunctions.json'), JSON.stringify(result));
console.log(`${objects.length} objects screened in ${Math.round((Date.now() - began) / 1000)} s:`, result.totals);

// The screening above is already published. If grading fails, the last grades stay in place.
try {
  const list = await fetchOnce('https://celestrak.org/SOCRATES/sort-minRange.csv', join(root, 'job/cache/socrates.csv'), 14 * HOUR, parseSocrates);
  const old = out('accuracy.json'), before: AccuracyFile | undefined = existsSync(old) ? JSON.parse(readFileSync(old, 'utf8')) : undefined;
  const marks = grade(objects, recs, hits, list.data, from, to, at, new Date(list.at).toISOString(), before);
  save(old, JSON.stringify(marks));
  console.log(`found ${marks.found} of ${marks.compared} (${((100 * marks.found) / marks.compared).toFixed(2)}%)`, { ...marks, history: marks.history.length, missed: marks.missed.length });
} catch (e) {
  console.error(`Not graded: ${(e as Error).message}. Wait at least 2 hours before running this again.`);
  process.exitCode = 1;
}
