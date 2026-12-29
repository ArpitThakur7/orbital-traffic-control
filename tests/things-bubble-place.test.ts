import { expect, test } from 'vitest';
import { back, enter, leave, moved, times, turn, unitTurn, type Moving } from '../shared/bubble/place.ts';
import type { Place, Turn, V3 } from '../shared/sim.ts';

const Q = (x: number, y: number, z: number, w: number) => unitTurn([x, y, z, w]);
const off = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((x, i) => x - b[i]));
/** As far out as the Earth, on a planet spinning a hundred times too fast, so a wrong term would show. */
const ground: Place = { at: [1.1e11, -9.2e10, 4e10], v: [18000, 21000, 9000], facing: Q(0.2, -0.5, 0.3, 0.8), turning: [1e-3, -2e-3, 7e-3], near: 'x' };
const thing: Moving = { at: [1200, -900, 2100], v: [35, -80, 12], facing: Q(-0.1, 0.4, 0.6, -0.3), spin: [0.4, 2, -1] };

test('into a bubble and back out changes nothing, in space and on the ground', () => {
  for (const place of [ground, { ...ground, turning: [0, 0, 0] as V3 }]) {
    const sky = leave(thing, place), home = enter(sky, place), again = leave(home, place);
    expect(off(home.at, thing.at)).toBeLessThan(1e-4); // as fine as numbers get this far from the star: 0.03 mm
    expect(off(home.v, thing.v)).toBeLessThan(1e-6); expect(off(home.spin, thing.spin)).toBeLessThan(1e-12); expect(off(home.facing, thing.facing)).toBeLessThan(1e-12);
    expect(off(again.at, sky.at)).toBeLessThan(1e-4); expect(off(again.v, sky.v)).toBeLessThan(1e-6);
  }
});

test('speed and spin in the sky are how fast the place and the facing in the sky really change', () => {
  // Turn the bubble by hand a moment on either side and measure.
  const p: Place = { ...ground, at: [6e6, 1e6, -2e6], v: [300, 100, 50] }, h = 1e-3, size = Math.hypot(...p.turning);
  const later = (t: number) => { const s = Math.sin((size * t) / 2) / size, by: Turn = [p.turning[0] * s, p.turning[1] * s, p.turning[2] * s, Math.cos((size * t) / 2)], place = { ...p, at: p.at.map((x, i) => x + p.v[i] * t) as V3, facing: times(by, p.facing) }; return leave({ ...thing, at: thing.at.map((x, i) => x + thing.v[i] * t) as V3 }, place); };
  const a = later(-h), b = later(h), now = leave({ ...thing, spin: [0, 0, 0] }, p);
  expect(off(now.v, b.at.map((x, i) => (x - a.at[i]) / (2 * h)))).toBeLessThan(1e-3);
  // A thing that keeps still in the bubble turns with it: check one of its corners.
  const corner = (m: Moving) => turn(m.facing, [1, 2, 3]), w = now.spin, c = corner(now), want = corner(b).map((x, i) => (x - corner(a)[i]) / (2 * h));
  expect(off([w[1] * c[2] - w[2] * c[1], w[2] * c[0] - w[0] * c[2], w[0] * c[1] - w[1] * c[0]], want)).toBeLessThan(1e-8);
});

test('moving the middle of a bubble leaves everything where it is in the sky', () => {
  const at: V3 = [900, -400, 120], v: V3 = [3, 4, -2], less = (a: V3, b: V3) => a.map((x, i) => x - b[i]) as V3;
  // In space the middle takes on a new speed as well. On the ground it only moves over.
  for (const [place, dv] of [[{ ...ground, turning: [0, 0, 0] }, v], [ground, [0, 0, 0]]] as [Place, V3][]) {
    const was = leave(thing, place), is = leave({ ...thing, at: less(thing.at, at), v: less(thing.v, dv) }, moved(place, at, dv));
    expect(off(was.at, is.at)).toBeLessThan(1e-4); expect(off(was.v, is.v)).toBeLessThan(1e-6);
  }
  expect(off(back(ground.facing, turn(ground.facing, at)), at)).toBeLessThan(1e-12);
});
