// Refreshes public/data/catalog.json. On any problem it stops without retrying and leaves the last good file in place.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildCatalog, debris2009, parseGp, parseSatcat } from './catalog.ts';
import { buildHistory } from './history.ts';
import { buildLeo } from './leo.ts';
import type { CatalogFile } from '../shared/types.ts';

const HOUR = 3600e3;
const GROUPS = ['active', 'fengyun-1c-debris', 'iridium-33-debris', 'cosmos-2251-debris'];

/** Returns the cached copy while it is fresh. CelesTrak blocks repeat downloads of unchanged data. */
export async function fetchOnce<T>(url: string, file: string, maxAge: number, parse: (body: string) => T, get: typeof fetch = fetch): Promise<{ data: T; at: number }> {
  if (existsSync(file) && Date.now() - statSync(file).mtimeMs < maxAge) return { data: parse(readFileSync(file, 'utf8')), at: statSync(file).mtimeMs };
  const res = await get(url, { signal: AbortSignal.timeout(300_000) });
  if (res.status !== 200) throw new Error(`${url} answered ${res.status}`);
  const body = await res.text(), data = parse(body);
  save(file, body);
  return { data, at: Date.now() };
}

/** Writes beside the target, then swaps, so a crash never leaves half a file. */
export function save(file: string, body: string | Uint8Array) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file + '.tmp', body);
  renameSync(file + '.tmp', file);
}

export function publish(catalog: CatalogFile, file: string) {
  const before = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as CatalogFile).rows.length : 0;
  if (catalog.rows.length < before * 0.7) throw new Error(`only ${catalog.rows.length} objects, down from ${before}`);
  save(file, JSON.stringify(catalog));
}

export async function refresh(root: string, get: typeof fetch = fetch) {
  const cache = (f: string) => join(root, 'job/cache', f), lists = [];
  let oldest = Infinity;
  for (const g of GROUPS) {
    const r = await fetchOnce(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${g}&FORMAT=json`, cache(g + '.json'), 2.1 * HOUR, parseGp, get);
    lists.push(r.data); oldest = Math.min(oldest, r.at);
  }
  const satcat = await fetchOnce('https://celestrak.org/pub/satcat.csv', cache('satcat.csv'), 24 * HOUR, parseSatcat, get);
  const catalog = buildCatalog(lists, satcat.data, new Date(oldest).toISOString());
  publish(catalog, join(root, 'public/data/catalog.json'));
  const raw = readFileSync(cache('satcat.csv'), 'utf8');
  save(join(root, 'public/data/debris-2009.json'), JSON.stringify(debris2009(raw, new Date().getUTCFullYear())));
  const history = buildHistory(raw, new Date(satcat.at).toISOString().slice(0, 10));
  save(join(root, 'public/data/history.bin'), history.bytes); save(join(root, 'public/data/history.json'), JSON.stringify(history.file));
  save(join(root, 'public/data/leo.json'), JSON.stringify(buildLeo(raw, new Date(satcat.at).toISOString().slice(0, 10))));
  return catalog;
}

if (import.meta.main) {
  try {
    const c = await refresh(join(import.meta.dirname, '..'));
    console.log(`${c.rows.length} objects, orbits fetched ${c.fetchedAt}`);
  } catch (e) {
    console.error(`Stopped: ${(e as Error).message}. The last good catalog is unchanged. Wait at least 2 hours before running this again.`);
    process.exit(1);
  }
}
