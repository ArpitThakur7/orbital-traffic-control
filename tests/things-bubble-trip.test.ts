import { expect, test } from 'vitest';
import { makeBubble } from '../shared/bubble/bubble.ts';
import { fall, ground, recentre, type Around } from '../shared/bubble/outside.ts';
import { add, enter, leave, size, times, type Moving } from '../shared/bubble/place.ts';
import { drift } from '../shared/engine.ts';
import type { Body, Hit, Laws, Orb, Place, Turn, V3 } from '../shared/sim.ts';

const STEP = 1 / 60, OURS: Laws = { gravity: 1, fade: 2, air: 1 }, NONE: V3 = [0, 0, 0], GM = 3.986004418e14, R = 6371000, SPIN = 7.2921159e-5;
/** The sky, until it is built: one lone round planet that moves steadily and turns, as far from its star as the Earth. Everything about it is exact. */
const sky = {
  orb: (t: number): Orb => ({ id: 'p', gm: GM, radius: R, at: [1.2e11 + 16000 * t, -8e10 + 22000 * t, 3e10 + 9000 * t], v: [16000, 22000, 9000], facing: [0, 0, Math.sin((SPIN * t) / 2), Math.cos((SPIN * t) / 2)], spin: [0, 0, SPIN], air: null, sea: null }),
  /** Free flight from time t for dt seconds. */
  fly(o: Moving, t: number, dt: number): Moving {
    const a = sky.orb(t), b = sky.orb(t + dt), p = Float64Array.from(add(o.at, a.at, -1)), v = Float64Array.from(add(o.v, a.v, -1)), w = size(o.spin) || 1, s = Math.sin((w * dt) / 2) / w; drift(p, v, 0, dt, GM);
    // Only for balls and cubes, whose spin never changes.
    return { at: add(b.at, [p[0], p[1], p[2]]), v: add(b.v, [v[0], v[1], v[2]]), facing: times([o.spin[0] * s, o.spin[1] * s, o.spin[2] * s, Math.cos((w * dt) / 2)], o.facing), spin: o.spin };
  },
};
/** Moves the middle of a falling bubble, and the planet, on by one step. */
const follow = (o: Around, live: Orb, t: number) => { const m = sky.fly({ ...o.place, spin: NONE }, t, STEP); o.place = { ...o.place, at: m.at, v: m.v }; Object.assign(live, sky.orb(t + STEP)); };
const body = (m: Moving, x: Partial<Body> = {}): Omit<Body, 'id'> => ({ stuff: 'steel', kg: 50, kelvin: 290, shapes: [{ shape: { box: [1, 1, 1] }, at: NONE, facing: [0, 0, 0, 1] }], ...m, ...x });
const off = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((x, i) => x - b[i]));
const apart = (a: Moving, b: Moving) => ({ mm: off(a.at, b.at) * 1000, mms: off(a.v, b.v) * 1000, facing: Math.min(off(a.facing, b.facing), off(a.facing, b.facing.map((x) => -x))), spin: off(a.spin, b.spin) });
const small = (e: ReturnType<typeof apart>) => { expect(e.mm).toBeLessThan(1); expect(e.mms).toBeLessThan(1); expect(e.facing).toBeLessThan(1e-6); expect(e.spin).toBeLessThan(1e-6); };
const Q = (x: number, y: number, z: number, w: number): Turn => { const n = Math.hypot(x, y, z, w); return [x / n, y / n, z / n, w / n]; };

test('a trip in space: sky, then 60 s in a falling bubble that is moved on the way, then sky, ends where the same flight in the sky does', async () => {
  const r = R + 400000, speed = Math.sqrt(GM / r), orb0 = sky.orb(0), ship: Moving = { at: add(orb0.at, [r * 0.8, r * 0.36, r * 0.48]), v: add(orb0.v, [-0.6 * speed, 0, 0.8 * speed]), facing: Q(1, 2, 3, 4), spin: NONE };
  let place: Place = { at: ship.at, v: ship.v, facing: Q(0.3, -0.2, 0.9, 0.4), turning: NONE, near: 'p' }; const frame = place.facing;
  // Comes in from 2.3 km away at 70 m/s, spinning, and passes close by. The ship burns its engine on the way, so the bubble has to follow it.
  const start = sky.fly(leave({ at: [2100, -900, 300], v: [-66, 24, 5], facing: Q(1, 0, 2, 1), spin: [0.7, -1.1, 0.4] }, place), 0, -30), b = await makeBubble();
  const id = b.add(body(enter(sky.fly(start, -30, 30), place))), me = b.add(body(enter(ship, place), { kg: 1e5 })), live = sky.orb(0), o = fall(place, live, OURS); let t = 0, moves = 0;
  for (let k = 0; k < 3600; k++) {
    b.push(me, [2e5, 5e4, 0]); b.step(o, STEP); follow(o, live, t); t += STEP;
    if (recentre(b, b.bodies().find((x) => x.id === me)!, o)) moves++;
  }
  place = o.place; expect(moves).toBeGreaterThan(0); expect(place.facing).toEqual(frame);
  const e = apart(sky.fly(leave(b.take(id), place), t, 30), sky.fly(start, -30, 120)); small(e);
});

test('a trip over a turning planet: sky, 20 s in a ground bubble that is moved on the way, sky', async () => {
  const live = sky.orb(0), o = ground(live, 0.75, 1.1, 0, [], OURS), b = await makeBubble(), start = sky.fly(leave({ at: [-1400, 900, 1500], v: [95, -60, 80], facing: Q(1, 0, 2, 1), spin: [0.7, -1.1, 0.4] }, o.place), 0, -5), id = b.add(body(enter(sky.fly(start, -5, 5), o.place))); let t = 0, moves = 0;
  for (let k = 0; k < 1200; k++) { b.step(o, STEP); t += STEP; Object.assign(live, sky.orb(t)); if (recentre(b, b.bodies()[0], o)) moves++; }
  expect(moves).toBeGreaterThan(0); const e = apart(sky.fly(leave(b.take(id), o.place), t, 5), sky.fly(start, -5, 30)); small(e);
});

test('a ball thrown on a turning planet drifts sideways by the textbook amount', async () => {
  // Straight up at 80 m/s it comes down to the west by 4/3 turning x cos(latitude) x v^3 / g^2. Thrown north it drifts east by turning x sin(latitude) x v x t^2, plus what falling adds.
  for (const lat of [0.2, 0.8]) for (const v of [[0, 0, 80], [0, 60, 40]] as V3[]) {
    const live = sky.orb(0), o = ground(live, lat, 0.4, 0, [], OURS), b = await makeBubble(), from = leave({ at: NONE, v, facing: [0, 0, 0, 1], spin: NONE }, o.place); b.add(body({ at: NONE, v, facing: [0, 0, 0, 1], spin: NONE }, { shapes: [{ shape: { ball: 0.1 }, at: NONE, facing: [0, 0, 0, 1] }] }));
    const n = Math.round((2 * v[2]) / 9.8 / STEP); for (let k = 0; k < n; k++) b.step(o, STEP);
    const t = n * STEP, east = b.bodies()[0].at[0];
    // Worked out without any turning effect: an exact orbit in the sky, seen from where the spot has turned to.
    const p = Float64Array.from(add(from.at, live.at, -1)), u = Float64Array.from(add(from.v, live.v, -1)); drift(p, u, 0, t, GM);
    const lon = 0.4 + SPIN * t, exact = -Math.sin(lon) * p[0] + Math.cos(lon) * p[1], g = GM / R ** 2 - SPIN ** 2 * R * Math.cos(lat) ** 2;
    const book = SPIN * (Math.sin(lat) * v[1] * t * t - Math.cos(lat) * (v[2] * t * t - (g * t ** 3) / 3));
    expect(Math.abs(east - exact)).toBeLessThan(1e-4); expect(Math.abs(east / book - 1)).toBeLessThan(0.02);
  }
});

test('moving the middle changes nothing physical', async () => {
  // The same crash twice, once with the middle moved 1.2 km while they fly, once not. A third thing only flies.
  const orb = sky.orb(0), r = R + 5e5, place: Place = { at: add(orb.at, [r, 0, 0]), v: add(orb.v, [0, Math.sqrt(GM / r), 0]), facing: Q(1, 1, 0, 1), turning: NONE, near: 'p' }, ends: Moving[][] = [], hits: Hit[] = [];
  for (const move of [false, true]) {
    let first: Hit[] = []; // a second, gentler slap can follow, and is too touchy to compare
    const live = sky.orb(0), o = fall(place, live, OURS), b = await makeBubble(); b.add(body({ at: [1200, 0, 0], v: [-5, 0, 0], facing: Q(1, 2, 3, 4), spin: [0, 1, 0] })); b.add(body({ at: [1170, 0.3, 0.2], v: [2, 0, 0], facing: Q(1, 0, 0, 4), spin: NONE }, { kg: 80, stuff: 'rubber' })); b.add(body({ at: [-900, 700, 0], v: [40, 0, 9], facing: Q(1, 0, 0, 4), spin: [1, 2, 3] }));
    for (let k = 0; k < 600; k++) { if (move && k === 60) expect(recentre(b, b.bodies()[0], o)).toBe(true); b.step(o, STEP); if (!first.length) first = b.hits(); follow(o, live, k * STEP); }
    hits.push(...first); ends.push(b.bodies().map((x) => leave(x, o.place)));
  }
  const [one, two, flew] = ends[0].map((x, i) => apart(x, ends[1][i])); expect(flew.mm).toBeLessThan(0.2); expect(flew.mms).toBeLessThan(0.001); expect(flew.facing).toBeLessThan(1e-9);
  // Rapier's 32 bits round differently in another place. That changes this 7 m/s crash by as much as starting 1 mm to one side does: 2.5 mm/s.
  expect(hits.length).toBe(2); expect(hits[0].speed).toBeCloseTo(hits[1].speed, 2); expect(hits[0].joules / hits[1].joules).toBeCloseTo(1, 2); for (const e of [one, two]) expect(e.mms).toBeLessThan(2.5);
});
