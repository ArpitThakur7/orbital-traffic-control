import { Triangle, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { makeBubble } from '../shared/bubble/bubble.ts';
import { ground } from '../shared/bubble/outside.ts';
import { add, back, size, times, turn, unitTurn } from '../shared/bubble/place.ts';
import { heightAt, type Recipe } from '../shared/ground/shape.ts';
import { makeTile, patchOf, under } from '../shared/ground/tiles.ts';
import type { Body, Orb, Patch, Turn, V3 } from '../shared/sim.ts';

const moon: Recipe = { seed: 7, radius: 1737400, kind: 'airless' }, tilted = unitTurn([0.3, -0.2, 0.5, 0.7]);
const orb: Orb = { id: 'moon', gm: 4.9028e12, radius: moon.radius, at: [1.2e11, -8e10, 3e10], v: [12e3, 25e3, 0], facing: tilted, spin: turn(tilted, [0, 0, 2.66e-6]), air: null, sea: null };

test('things dropped on the real ground of a turning, tilted Moon come to rest on the very triangles that are drawn', async () => {
  const lat = 0.7, lon = 0.9, way: V3 = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)], high = heightAt(moon, ...way), patches: Patch[] = [], o = ground(orb, lat, lon, high, patches, { gravity: 1, fade: 2, air: 1 }), [x, y, z, w] = orb.facing;
  // The bubble's middle and axes as the planet itself sees them: that is where its ground stands still.
  const at = back(orb.facing, add(o.place.at, orb.at, -1)), facing: Turn = times([-x, -y, -z, w], o.place.facing);
  const b = await makeBubble(), one: Omit<Body, 'id'> = { stuff: 'rock', at: [0, 0, 0], v: [0, 0, 0], facing: [0, 0, 0, 1], spin: [0, 0, 0], kg: 500, kelvin: 250, shapes: [] }, flat = { at: [0, 0, 0] as V3, facing: [0, 0, 0, 1] as Turn };
  for (let i = 0; i < 8; i++) { const spot: V3 = [(i % 4) * 6 - 9, i < 4 ? -4 : 4, 5]; b.add({ ...one, at: spot, spin: [0.3, 0.2, 0], shapes: [i % 2 ? { ...flat, shape: { box: [1, 1.4, 0.8] } } : { ...flat, shape: { ball: 0.6 } }] }); }
  const rolls: V3[][] = [];
  // Boulders roll downhill for a long way, so the finest tiles are laid under each thing as it goes, like in the plan.
  for (let k = 0; k < 60 * 60; k++) { if (k % 30 === 0) for (const m of b.bodies()) for (const key of under(moon, add(at, turn(facing, m.at)))) if (!patches.some((p) => p.id === String(key))) patches.push(patchOf(makeTile(moon, key), at, facing)); b.step(o, 1 / 60); if (k > 5 * 60 && k < 25 * 60 && k % 10 === 0) for (const m of b.bodies()) (rolls[m.id] ??= []).push(m.at); }
  const all = patches.flatMap((p) => Array.from({ length: p.index.length / 3 }, (_, k) => new Triangle(...([0, 1, 2].map((c) => new Vector3().fromArray(p.points, p.index[k * 3 + c] * 3)) as [Vector3, Vector3, Vector3])))), to = new Vector3();
  /** Distance to the drawn ground, negative below it. */
  const off = (p: V3) => { const v = new Vector3(...p); let best = Infinity, sign = 1; for (const t of all) { if (Math.abs(t.a.x - p[0]) > 4 || Math.abs(t.a.y - p[1]) > 4) continue; const d = t.closestPointToPoint(v, to).distanceTo(v); if (d < best) { best = d; sign = Math.sign(t.getNormal(new Vector3()).dot(v.clone().sub(to))) || 1; } } return best * sign; };
  for (const m of b.bodies()) {
    const { shape } = m.shapes[0];
    // A boulder rolls and leaps down the hill, metres high in Moon gravity. So all along the way: never in the ground, and touching it again and again.
    if ('ball' in shape) { const gaps = rolls[m.id].map((p) => off(p) - shape.ball); expect(Math.min(...gaps), 'ball').toBeGreaterThan(-0.01); expect(gaps.filter((g) => g < 0.01).length, 'ball touches').toBeGreaterThan(20); }
    else if ('box' in shape) { expect(size(m.v)).toBe(0); const [a, c, d] = shape.box, corners = [-1, 1].flatMap((i) => [-1, 1].flatMap((j) => [-1, 1].map((k) => off(add(m.at, turn(m.facing, [(i * a) / 2, (j * c) / 2, (k * d) / 2])))))); expect(Math.min(...corners), 'deepest corner').toBeGreaterThan(-0.01); expect(Math.min(...corners)).toBeLessThan(0.15); }
  }
}, 60000);
