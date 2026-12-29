import { finest, heightAt, type Recipe } from '../../shared/ground/shape.ts';
import { above, keyOf, kids, partsOf, pick } from '../../shared/ground/tiles.ts';
import type { V3 } from '../../shared/sim.ts';
import { crew } from '../scene/world/ground.ts';
import type { Ask, Made } from '../workers/ground.ts';
import type { Row } from './row.ts';

const WORLDS: Recipe[] = [{ seed: 7, radius: 1737400, kind: 'airless' }, { seed: 11, radius: 6378137, kind: 'hills' }], WAY: V3 = [0.48, 0.6, 0.64];
const middle = (a: number[]) => a.toSorted((x, y) => x - y)[a.length >> 1], ms = (v: number) => `${v < 10 ? v.toFixed(1) : Math.round(v)} ms`;

/** Has some workers make these tiles, and gives back how long each took. */
const make = (workers: Worker[], recipe: Recipe, keys: number[]) => new Promise<number[]>((done, fail) => {
  const took: number[] = []; workers.forEach((w, i) => {
    w.onerror = (e) => fail(new Error(e.message)); w.onmessage = ({ data }: MessageEvent<Made>) => { took.push(data.ms); if (took.length === keys.length) done(took); };
    w.postMessage({ view: 0, recipe, keys: keys.filter((_, k) => k % workers.length === i) } satisfies Ask);
  });
});
/** Tiles of one level from all over the world. */
const spread = (level: number, n: number) => Array.from({ length: n }, (_, i) => keyOf(i % 6, level, Math.floor(((i * 7919 + 37) % 1009) / 1009 * 2 ** level), Math.floor(((i * 104729 + 11) % 1013) / 1013 * 2 ** level)));

/**
 * Flies an eye along a path and asks for tiles as GroundView does, with this many workers that each need `each` ms for a tile. The clock is worked out, so a flight of 50 s is measured in a second.
 * waits: how long each tile was waited for. below: how long until the ground straight under the eye could be shown, which takes its three neighbours in the same square too, on every level. after: how long after the end everything was there. All in ms.
 * shortcut: leaves out the few ms for sending a tile and putting it on the graphics card, measure a real flight in M1.
 */
function fly(recipe: Recipe, path: (t: number) => V3, seconds: number, workers: number, each: number) {
  const ready = new Map(pick(recipe, path(0)).map((k) => [k, 0])), since = new Map<number, number>(), first = new Map<number, number>(), free = new Array<number>(workers).fill(0), waits: number[] = []; const below: number[] = [], split = new Set<number>(); let queue: number[] = [], last: V3 | null = null, after = 0, clock = 0;
  const there = (k: number): boolean => ready.get(k)! <= clock || (split.has(k) && kids(k).every(there)), whole = (k: number): boolean => partsOf(k)[1] === 0 || (kids(above(k)).every(there) && whole(above(k)));
  for (let t = 0; t <= seconds || ((queue.length || free.some((f) => f > clock)) && t < seconds + 10); t += 1 / 60) {
    clock = t; const eye = path(Math.min(t, seconds)), up = Math.sqrt(eye[0] ** 2 + eye[1] ** 2 + eye[2] ** 2) - recipe.radius;
    if (!last || Math.hypot(eye[0] - last[0], eye[1] - last[1], eye[2] - last[2]) > 5 + 0.02 * Math.max(0, up)) {
      const wanted = pick(recipe, eye); last = eye; if (!first.has(wanted[0])) first.set(wanted[0], t); for (const k of wanted) for (let up = k; partsOf(up)[1] && !split.has((up = above(up))); ) split.add(up); queue = wanted.filter((k) => !ready.has(k)); const now = new Set(queue);
      for (const k of since.keys()) if (!now.has(k)) since.delete(k); for (const k of queue) if (!since.has(k)) since.set(k, t);
    }
    for (let w = 0; w < workers; w++) while (free[w] <= t && queue.length) { const key = queue.shift()!, end = Math.max(free[w], t) + each / 1000, wait = (end - since.get(key)!) * 1000; free[w] = end; ready.set(key, end); since.delete(key); waits.push(wait); after = Math.max(after, (end - seconds) * 1000); }
    for (const [k, from] of first) if (from >= 0 && whole(k)) { below.push((t - from) * 1000); first.set(k, -1); }
  }
  for (const from of first.values()) if (from >= 0) below.push((clock - from) * 1000); // never complete: late by at least this
  return { waits: waits.sort((a, b) => a - b), below: Math.max(0, ...below), after };
}

export async function measure(): Promise<Row[]> {
  const rows: Row[] = [], workers = crew();
  try {
    for (const recipe of WORLDS) {
      const name = recipe.kind === 'airless' ? 'Moon-like' : 'Desert', deep = finest(recipe);
      await make(workers, recipe, spread(deep, 8 * workers.length)); // lets the browser compile the code first
      for (const [what, level] of [['coarse', 1], ['middle', deep >> 1], ['finest', deep]] as const) { const t = await make(workers.slice(0, 1), recipe, spread(level, 40)), m = middle(t); rows.push({ what: `${name} tile, ${what} (level ${level})`, value: `${ms(m)}, slowest ${ms(Math.max(...t))}`, ok: m <= 10 }); }
      const busy = middle(await make(workers, recipe, spread(deep, 20 * workers.length))), up = (h: number): V3 => { const r = recipe.radius + ground + h; return [WAY[0] * r, WAY[1] * r, WAY[2] * r]; }, ground = heightAt(recipe, ...WAY);
      rows.push({ what: `${name} tile with ${workers.length} workers busy at once`, value: ms(busy) });
      const side: V3 = [0.8, 0, -0.6].map((c, i) => c - WAY[i] * (0.8 * WAY[0] - 0.6 * WAY[2])) as V3, long = Math.hypot(...side), high = recipe.radius + ground + 10e3;
      const over = (t: number): V3 => { const a = (1600 * t) / high; return WAY.map((c, i) => (c * Math.cos(a) + (side[i] / long) * Math.sin(a)) * high) as V3; };
      for (const [what, path, seconds] of [['falling 2 km/s from 100 km to 100 m', (t: number) => up(100e3 - 2000 * t), 49.95], ['flying 1.6 km/s, 10 km up, 30 s', over, 30]] as const) {
        const { waits, below, after } = fly(recipe, path, seconds, workers.length, busy);
        rows.push({ what: `${name}, ${what}`, value: `${waits.length} tiles, half of them there within ${ms(middle(waits))}, the last after ${ms(waits.at(-1)!)}. Ground straight below complete at most ${ms(below)} late. All there ${ms(after)} after the end` });
      }
    }
  } catch (e) { rows.push({ what: 'Ground tiles', value: `failed: ${e instanceof Error ? e.message : e}`, ok: false }); }
  for (const w of workers) w.terminate();
  return rows;
}
