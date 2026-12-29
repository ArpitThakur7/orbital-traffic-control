import * as THREE from 'three';
import { expect, test } from 'vitest';
import { add, turn, unitTurn } from '../shared/bubble/place.ts';
import type { Turn, V3 } from '../shared/sim.ts';
import { heightAt, type Recipe } from '../shared/ground/shape.ts';
import { keyOf, makeTile, partsOf, under } from '../shared/ground/tiles.ts';
import { maker, type Ask, type Made } from '../src/workers/ground.ts';
import { GroundView } from '../src/scene/world/ground.ts';

const small: Recipe = { seed: 3, radius: 9000, kind: 'airless' }; // few levels, so the test is quick
const height = (v: V3) => Math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2);

test('the worker makes the nearest first, and drops what a new list no longer asks for', async () => {
  const made: number[] = []; let free = () => {}; const work = maker((m) => made.push(m.tile.key), () => new Promise<void>((r) => (free = r)));
  const [a, b, c, d] = [0, 1, 2, 3].map((x) => keyOf(0, 2, x, 0)), done = work({ view: 1, recipe: small, keys: [a, b, c] });
  expect(made).toEqual([a]); void work({ view: 1, recipe: small, keys: [d, b] }); // while the first is just finished
  for (let i = 0; i < 4; i++) { free(); await new Promise((r) => setTimeout(r)); } await done;
  expect(made).toEqual([a, d, b]);
});

/** Stands in for a worker: makes one tile each time it is told to. */
class Slow {
  heard: ((e: MessageEvent<Made>) => void)[] = []; ask: Ask | null = null;
  postMessage(ask: Ask) { this.ask = { ...ask, keys: [...ask.keys] }; } addEventListener(_: string, f: (e: MessageEvent<Made>) => void) { this.heard.push(f); } removeEventListener(_: string, f: (e: MessageEvent<Made>) => void) { this.heard = this.heard.filter((g) => g !== f); }
  one() { const key = this.ask?.keys.shift(); if (key !== undefined) this.heard.forEach((f) => f({ data: { view: this.ask!.view, tile: makeTile(this.ask!.recipe, key), ms: 0 } } as unknown as MessageEvent<Made>)); }
}

test('there is never a hole or an overlap while tiles come and go, and the finest are there in the end', async () => {
  const scene = new THREE.Scene(), crew = [new Slow(), new Slow()], view = new GroundView(scene, small, crew as unknown as Worker[]), way: V3 = [0.48, 0.6, 0.64], ground = small.radius + heightAt(small, ...way);
  const shown = () => { const out: number[] = []; scene.traverse((o) => { if (o instanceof THREE.Mesh && o.visible) out.push(o.userData.key); }); return out; };
  let started = false, now = 0, longest = 0, checked = 0;
  const look = async (up: number, tiles: number) => {
    const eye = way.map((c) => c * (ground + up)) as V3; view.update(eye, [0, 0, 0, 1], eye.map((c) => -c) as V3, [], (now += 16));
    const keys = shown(), all = new Set(keys); started ||= keys.length > 0; expect(all.size).toBe(keys.length);
    if (started) { expect(keys.reduce((n, k) => n + 4 ** -partsOf(k)[1], 0)).toBe(6); for (const k of keys) { const [f, l, x, y] = partsOf(k); for (let m = l - 1; m >= 0; m--) expect(all.has(keyOf(f, m, x >> (l - m), y >> (l - m)))).toBe(false); } } // covered exactly once
    for (let i = 0; i < tiles; i++) for (const w of crew) w.one(); await new Promise((r) => setTimeout(r)); longest = Math.max(longest, keys.length); return keys;
  };
  for (let up = 12000; up > 3; up *= 0.96) await look(up, 1); // falling faster than the tiles come
  expect(started).toBe(true); expect(view.ready(way.map((c) => c * ground) as V3)).toBe(false);
  for (let i = 0; i < 200; i++) await look(3, 4);
  const keys = await look(3, 0); expect(view.ready(way.map((c) => c * ground) as V3)).toBe(true); for (const k of under(small, way)) expect(keys).toContain(k);
  // The ground you see is where the engine's ground is, also when the planet has turned.
  const facing: Turn = unitTurn([0.3, -0.2, 0.5, 0.7]), eye = way.map((c) => c * (ground + 3)) as V3, centre = turn(facing, eye).map((c) => -c) as V3; view.update(eye, facing, centre, [], (now += 16)); scene.updateMatrixWorld();
  scene.traverse((o) => { if (!(o instanceof THREE.Mesh) || !o.visible || !under(small, way).includes(o.userData.key)) return; const t = makeTile(small, o.userData.key), p = new THREE.Vector3().fromArray(t.points, 300), seen = o.localToWorld(p.clone()), should = add(centre, turn(facing, add(t.middle, p.toArray()))); expect(seen.distanceTo(new THREE.Vector3(...should))).toBeLessThan(1e-3); checked++; });
  expect(checked).toBeGreaterThan(0);
  for (let up = 3; up < 40000; up *= 1.2) await look(up, 1); for (let i = 0; i < 100; i++) await look(40000, 4);
  expect((await look(40000, 0)).length).toBeLessThan(longest / 4); expect(height(way)).toBeCloseTo(1, 9);
  view.dispose(); expect(shown()).toEqual([]); expect(crew.every((w) => !w.heard.length)).toBe(true);
}, 60e3);
