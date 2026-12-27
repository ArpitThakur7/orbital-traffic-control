import { existsSync, mkdtempSync, readFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, test, vi } from 'vitest';
import { refresh } from '../job/fetch.ts';
import { readCatalog } from '../shared/types.ts';

const gp = (id: number) => ({ OBJECT_NAME: `SAT ${id}`, OBJECT_ID: '2020-001A', EPOCH: '2026-12-27T00:00:00', MEAN_MOTION: 15, ECCENTRICITY: 0.001, INCLINATION: 50, RA_OF_ASC_NODE: 1, ARG_OF_PERICENTER: 2, MEAN_ANOMALY: 3, NORAD_CAT_ID: id, BSTAR: 0, MEAN_MOTION_DOT: 0, MEAN_MOTION_DDOT: 0 });
const orbits = JSON.stringify(Array.from({ length: 10 }, (_, i) => gp(101780 + i)));
const satcat = 'OBJECT_NAME,OBJECT_ID,NORAD_CAT_ID,OBJECT_TYPE,OPS_STATUS_CODE,OWNER,LAUNCH_DATE\n' + Array.from({ length: 1000 }, (_, i) => `"A, B",2020-001A,${101781 + i},DEB,,US,2020-01-01`).join('\n');
const good = (url: string) => (url.includes('satcat') ? satcat : orbits);
const server = (reply: (url: string) => string | number) => vi.fn(async (url: string | URL | Request) => { const r = reply(String(url)); return typeof r === 'number' ? new Response('no', { status: r }) : new Response(r); });

let root: string, out: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'otc-')); out = join(root, 'public/data/catalog.json'); });
const expireCache = () => { for (const f of ['active', 'fengyun-1c-debris', 'iridium-33-debris', 'cosmos-2251-debris']) utimesSync(join(root, 'job/cache', f + '.json'), 0, 0); };

test('publishes objects, including 6-digit IDs and ones missing from SATCAT', async () => {
  await refresh(root, server(good));
  const list = readCatalog(JSON.parse(readFileSync(out, 'utf8')));
  expect(list).toHaveLength(10);
  expect(list[0]).toMatchObject({ id: 101780, type: 'UNK', owner: '' });
  expect(list[1]).toMatchObject({ id: 101781, type: 'DEB', owner: 'US' });
});

test('does not download again while the cache is fresh', async () => {
  const s = server(good);
  await refresh(root, s); await refresh(root, s);
  expect(s).toHaveBeenCalledTimes(5);
});

test.each([['403', 403], ['503', 503], ['a truncated file', orbits.slice(0, -20)], ['an error page', '<html>busy</html>'], ['an empty list', '[]']])('on %s: stops at once, keeps the old catalog', async (_, reply) => {
  await refresh(root, server(good));
  const before = readFileSync(out, 'utf8'), bad = server(() => reply);
  expireCache();
  await expect(refresh(root, bad)).rejects.toThrow();
  expect(bad).toHaveBeenCalledTimes(1);
  expect(readFileSync(out, 'utf8')).toBe(before);
});

test('refuses a truncated SATCAT and publishes nothing', async () => {
  await expect(refresh(root, server((u) => (u.includes('satcat') ? satcat.slice(0, -25) : orbits)))).rejects.toThrow('cut off');
  expect(existsSync(out)).toBe(false);
});

test('refuses a catalog that suddenly shrank', async () => {
  await refresh(root, server(good));
  expireCache();
  await expect(refresh(root, server((u) => (u.includes('satcat') ? satcat : JSON.stringify([gp(1), gp(2)]))))).rejects.toThrow('down from');
});
