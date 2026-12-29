import { expect, test } from 'vitest';
import { dice } from '../shared/breakup.ts';
import { makeBubble } from '../shared/bubble/bubble.ts';
import { fall, flat, ground, low, recentre } from '../shared/bubble/outside.ts';
import { add, back, cross, dot, size, turn } from '../shared/bubble/place.ts';
import type { Body, Laws, Orb, Patch, Place, V3 } from '../shared/sim.ts';

const G = 9.81, STEP = 1 / 60, OURS: Laws = { gravity: 1, fade: 2, air: 1 }, NONE: V3 = [0, 0, 0];
const thing = (o: Partial<Body>): Omit<Body, 'id'> => ({ stuff: 'steel', at: NONE, v: NONE, facing: [0, 0, 0, 1], spin: NONE, kg: 1000, kelvin: 290, shapes: [{ shape: { box: [1, 1, 1] }, at: NONE, facing: [0, 0, 0, 1] }], ...o });
const ball = (r: number): Body['shapes'] => [{ shape: { ball: r }, at: NONE, facing: [0, 0, 0, 1] }];
const earth = (): Orb => ({ id: 'earth', gm: 3.986004418e14, radius: 6371000, at: [1.2e11, -8e10, 3e10], v: [16000, 22000, 9000], facing: [0, 0, 0, 1], spin: [0, 0, 7.2921159e-5], air: { pascal: 101325, kelvin: 288, gas: 0.02896 }, sea: { level: 6371000, kgm3: 1025 } });
/** A square of ground, a little rough so that its triangles matter. */
function patch(id: string, x0: number, y0: number, wide: number, z = 0, rough = 0): Patch {
  const n = 32, points = new Float32Array((n + 1) ** 2 * 3), index: number[] = [];
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) points.set([x0 + (x / n) * wide, y0 + (y / n) * wide, z + rough * (((x * 7 + y * 13) % 5) / 5)], (y * (n + 1) + x) * 3);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = y * (n + 1) + x, b = a + n + 1; index.push(a, a + 1, b + 1, a, b + 1, b); }
  return { id, points, index: Uint32Array.from(index) };
}

test('a dropped ball lands when the textbook says, reports how hard, and bounces as its stuff does', async () => {
  const b = await makeBubble(), o = flat(G), id = b.add(thing({ stuff: 'rubber', shapes: ball(0.25), kg: 2, at: [3, 1, 20.25] })); let t = 0, top = 0;
  while (!b.hits().length && t < 5) { b.step(o, STEP); t += STEP; }
  const [h] = b.hits(); expect(Math.abs(t - Math.sqrt(40 / G))).toBeLessThan(2 * STEP); expect(h.a).toBe(id); expect(h.b).toBe(0); expect(Math.hypot(h.at[0] - 3, h.at[1] - 1)).toBeLessThan(0.01);
  expect(Math.abs(h.speed / Math.sqrt(40 * G) - 1)).toBeLessThan(0.01); expect(Math.abs(h.joules / (2 * G * 20) - 1)).toBeLessThan(0.02);
  for (let k = 0; k < 120; k++) { b.step(o, STEP); top = Math.max(top, b.bodies()[0].at[2] - 0.25); }
  expect(Math.abs(top / 20 - 0.8 ** 2)).toBeLessThan(0.03);
});

test('a ball that rolls over the triangles of the ground goes as far as its speed says, across a seam too, and rests on them within 1 cm', async () => {
  const b = await makeBubble(), o = flat(G), tiles = [patch('a', -64, -32, 64), patch('b', 0, -32, 64)]; o.patches = () => tiles; b.add(thing({ shapes: ball(0.5), at: [-20, 0.3, 0.5], v: [10, 0, 0], spin: [0, 20, 0] })); let gone = 0;
  for (let k = 0; k < 240; k++) { b.step(o, STEP); const [x] = b.bodies(); gone += x.v[0] * STEP; expect(Math.abs(x.at[2] - 0.5)).toBeLessThan(0.01); }
  const [x] = b.bodies(); expect(gone).toBeGreaterThan(39); expect(Math.abs(x.at[0] + 20 - gone)).toBeLessThan(0.05); expect(Math.abs(x.at[1] - 0.3)).toBeLessThan(0.02);
});

test('a box at 300 m/s does not pass through the floor, or through the ground of a planet', async () => {
  for (const o of [flat(G), ground(earth(), 0.8, 2, 100, [patch('a', -100, -100, 200, 0, 0.3)], OURS)]) for (const at of [[0.3, 0.2, 50], [7.7, -3.1, 52.3]] as V3[]) {
    const b = await makeBubble(); b.add(thing({ at, v: [10, 5, -300], facing: turnOf([0.3, 0.5, 0.1]), spin: [3, 1, 2] })); let lowest = 99, hit = 0;
    for (let k = 0; k < 120; k++) { b.step(o, STEP); lowest = Math.min(lowest, b.bodies()[0].at[2]); hit = Math.max(hit, ...b.hits().map((h) => h.speed)); }
    expect(lowest).toBeGreaterThan(0.4); expect(hit).toBeGreaterThan(290); expect(hit).toBeLessThan(310);
  }
});
const turnOf = ([x, y, z]: V3): Body['facing'] => [x, y, z, Math.sqrt(1 - x * x - y * y - z * z)];

test('things faster than Rapier can count fly on at full speed, and still hit what is in the way', async () => {
  const o = flat(G), b = await makeBubble(), id = b.add(thing({ at: [0, 0, 2000], v: [300, 0, -3000], facing: turnOf([0.3, 0.5, 0.1]) })); let k = 0;
  for (; k < 30; k++) b.step(o, STEP); const t = k * STEP; expect(size(add(b.bodies()[0].at, [300 * t, 0, 2000 - 3000 * t - (G * t * t) / 2], -1))).toBeLessThan(1e-3); // the 1 mm is Rapier's own way of adding up, seen when it is taken for touching
  const hits = []; for (; k < 60; k++) { b.step(o, STEP); hits.push(...b.hits()); expect(b.bodies()[0].at[2]).toBeGreaterThan(0.4); }
  expect(hits[0]).toMatchObject({ a: id, b: 0 }); expect(Math.abs(hits[0].speed - 3006.5)).toBeLessThan(1); expect(hits[0].at[2]).toBeCloseTo(0, 2);
  // Two of them in space: together they keep their momentum, and no more energy comes out than went in.
  const space = fall({ at: NONE, v: NONE, facing: [0, 0, 0, 1], turning: NONE, near: null }, { ...earth(), gm: 0 }, OURS), c = await makeBubble(), sum = () => c.bodies().reduce((s, x) => add(s, x.v, x.kg), NONE), power = () => c.bodies().reduce((s, x) => s + (x.kg * dot(x.v, x.v)) / 2, 0);
  c.add(thing({ at: [-505, 0.3, 0.1], v: [5000, 0, 0], kg: 10, shapes: ball(0.2) })); c.add(thing({ kg: 900, facing: turnOf([0.2, 0.1, 0.4]) })); const was = sum(), had = power(); let hit;
  for (let i = 0; i < 30; i++) { c.step(space, STEP); hit ??= c.hits()[0]; } expect(hit!.speed).toBeGreaterThan(3000); expect(size(add(sum(), was, -1)) / size(was)).toBeLessThan(1e-4); expect(power()).toBeLessThan(had); expect(size(c.bodies()[1].v)).toBeGreaterThan(10);
});

test('nothing thrown at the ground gets through it, not even long thin things that start to whirl', async () => {
  const { next } = dice(3), r = (a: number, b: number) => a + (b - a) * next(), b = await makeBubble(), o = flat(G); b.step(o, STEP);
  for (let k = 0; k < 300; k++) { const l = r(0.5, 2), w = r(0.05, 0.4); b.add(thing({ stuff: k % 2 ? 'steel' : 'rock', kg: r(1, 3000), at: [((k % 20) - 10) * 8, (Math.floor(k / 20) - 7) * 8, 5], v: [r(-20, 20), r(-20, 20), -r(50, 900)], facing: turnOf([r(-0.5, 0.5), r(-0.5, 0.5), r(-0.5, 0.5)]), spin: [r(-9, 9), r(-9, 9), r(-9, 9)], shapes: [{ shape: k % 3 ? { tube: [w / 2, l] } : { box: [w, l, 0.7] }, at: NONE, facing: [0, 0, 0, 1] }] })); }
  for (let k = 0; k < 120; k++) b.step(o, STEP); expect(b.bodies().filter((x) => x.at[2] < -0.1 && Math.hypot(x.at[0], x.at[1]) < 240).length).toBe(0);
});

test('in space, slow things keep drifting and bumps keep the momentum', async () => {
  const orb = earth(), r = 6771000, place: Place = { at: add(orb.at, [r, 0, 0]), v: orb.v, facing: [0, 0, 0, 1], turning: NONE, near: 'earth' }, o = fall(place, { ...orb, gm: 0 }, OURS);
  const b = await makeBubble(), slow = b.add(thing({ at: [100, 0, 0], v: [0.05, 0, 0] })), still = b.add(thing({ at: [0, 50, 0] })), p = b.add(thing({ at: [-10, 0, 0], v: [2, 0.1, 0], spin: [0, 1, 0], kg: 500 })), q = b.add(thing({ at: [0, 0.4, 0.3], stuff: 'rubber' }));
  // Two that touch, drifting together, are not stopped either.
  const pair = [b.add(thing({ at: [0, -80, 0], v: [0.05, 0, 0] })), b.add(thing({ at: [0, -80, 1], v: [0.05, 0, 0] }))];
  const sum = () => b.bodies().filter((x) => x.id === p || x.id === q).reduce((s, x) => add(s, x.v, x.kg), NONE), was = sum(); let hits = 0;
  for (let k = 0; k < 3600; k++) { b.step(o, STEP); hits += b.hits().length; }
  const get = (id: number) => b.bodies().find((x) => x.id === id)!;
  expect(get(slow).at[0]).toBeCloseTo(103, 6); expect(get(still).at).toEqual([0, 50, 0]); expect(hits).toBeGreaterThan(0); expect(size(add(sum(), was, -1)) / size(was)).toBeLessThan(1e-5);
  for (const id of pair) expect(Math.abs(get(id).at[0] - 3)).toBeLessThan(0.001);
});

test('a pile comes to rest on the turning planet and falls asleep, and wakes when it should', async () => {
  const orb = earth(), tiles = [patch('a', -64, -64, 64), patch('b', 0, -64, 64), patch('c', -64, 0, 64), patch('d', 0, 0, 64)], o = ground(orb, 0.9, -1.3, 240, tiles, OURS), b = await makeBubble();
  const ids = Array.from({ length: 10 }, (_, k) => b.add(thing({ at: [20 + (k % 4) * 1.02, 20 + (k > 3 ? 0.3 : 0), 0.5 + Math.floor(k / 4) * 1.001] }))); expect(b.awake()).toBe(10);
  for (let k = 0; k < 600; k++) b.step(o, STEP);
  expect(b.awake()).toBe(0); const rest = b.bodies().map((x) => x.at); for (const [x, y, z] of rest) { expect(Math.abs(z - 0.5 - Math.round(z - 0.5))).toBeLessThan(0.01); expect(Math.hypot(x - 21.5, y - 20.2)).toBeLessThan(2); }
  // Ground far off comes and goes: nothing here notices.
  tiles.splice(0, 1, patch('e', 200, 0, 64)); for (let k = 0; k < 60; k++) b.step(o, STEP);
  expect(b.awake()).toBe(0); expect(b.bodies().map((x) => x.at)).toEqual(rest);
  // Moving the middle stirs it for one step, by a fifth of a millimetre.
  expect(recentre(b, { at: [1000.4, 300.2, 1.7], v: [4, 0, 0] }, o)).toBe(true); b.step(o, STEP); expect(b.awake()).toBe(0); for (let k = 0; k < 60; k++) b.step(o, STEP);
  b.bodies().forEach((x, i) => expect(size(add(add(x.at, [1000, 300, 2]), rest[i], -1))).toBeLessThan(5e-4));
  // Taking the lowest one away, stronger gravity and a push all wake it. So does losing the ground.
  b.push(ids[9], [0, 0, 3e4]); b.step(o, STEP); expect(b.awake()).toBeGreaterThan(0); for (let k = 0; k < 300; k++) b.step(o, STEP); expect(b.awake()).toBe(0);
  const heavy = ground(orb, 0.9, -1.3, 240, tiles, { ...OURS, gravity: 1.5 }); b.step(heavy, STEP); expect(b.awake()).toBe(10); for (let k = 0; k < 300; k++) b.step(heavy, STEP); expect(b.awake()).toBe(0);
  b.take(ids[0]); b.step(heavy, STEP); expect(b.awake()).toBeGreaterThan(0); for (let k = 0; k < 300; k++) b.step(heavy, STEP); expect(b.awake()).toBe(0);
  tiles.length = 0; for (let k = 0; k < 30; k++) b.step(heavy, STEP); expect(b.awake()).toBe(9); for (const x of b.bodies()) expect(x.v[2]).toBeLessThan(-4);
});

test('a ship of several shapes keeps its path and its spin while its kg falls', async () => {
  const o = fall({ at: [1e11, 0, 0], v: [0, 3e4, 0], facing: [0, 0, 0, 1], turning: NONE, near: null }, { ...earth(), gm: 0 }, OURS), b = await makeBubble();
  // Lopsided: a long hull, two tanks and a nose, spinning about no axis of its own.
  const shapes: Body['shapes'] = [{ shape: { tube: [2, 20] }, at: [0, 0, 0], facing: [0, 0, 0, 1] }, { shape: { box: [3, 6, 3] }, at: [4, -5, 0], facing: [0, 0, 0, 1] }, { shape: { ball: 1.5 }, at: [-3, 2, 1], facing: [0, 0, 0, 1] }, { shape: { hull: Float32Array.of(-2, 10, -2, 2, 10, -2, 2, 10, 2, -2, 10, 2, 0, 15, 0) }, at: NONE, facing: [0, 0, 0, 1] }];
  const id = b.add(thing({ shapes, kg: 200000, at: [0, 0, 0], v: [10, -4, 2], spin: [0.05, 0.4, 0.02] })), first = b.bodies()[0], lone = await makeBubble(); lone.add(first);
  // Only gas leaves, and it takes its own share of the motion with it. So per kg nothing changes, and the ship moves exactly as one that burns nothing.
  for (let k = 0; k < 3600; k++) { b.weigh(id, 200000 - (k + 1) * 25); b.step(o, STEP); lone.step(o, STEP); }
  const [now] = b.bodies(), [same] = lone.bodies(); expect(now.kg).toBe(110000);
  expect(size(add(now.v, first.v, -1))).toBeLessThan(1e-9); expect(size(add(add(now.at, first.at, -1), first.v, -60))).toBeLessThan(1e-6); expect(size(add(now.spin, same.spin, -1))).toBeLessThan(1e-9);
  // A push through its middle speeds it up by force over its mass now, without turning it.
  b.push(id, [1.1e6, 0, 0]); b.step(o, STEP); lone.step(o, STEP); expect(b.bodies()[0].v[0] - now.v[0]).toBeCloseTo(10 / 60, 9); expect(size(add(b.bodies()[0].spin, lone.bodies()[0].spin, -1))).toBeLessThan(1e-9);
  // Pushed off to one side it turns as well: spin gained, times what resists it, is the turning effect of the push.
  const at = b.bodies()[0].at; for (let k = 0; k < 10; k++) { const c = b.bodies()[0].at; b.push(id, [1e5, 0, 0], add(c, [0, 0, 1])); b.push(id, [-1e5, 0, 0], add(c, [0, 0, -1])); b.step(o, STEP); lone.step(o, STEP); }
  expect(size(add(b.bodies()[0].spin, lone.bodies()[0].spin, -1))).toBeGreaterThan(0.001); expect(at).not.toEqual(b.bodies()[0].at);
});

test('things flip and wobble by themselves as a spinning wing nut does, and keep their spin exactly', async () => {
  const o = fall({ at: NONE, v: NONE, facing: [0, 0, 0, 1], turning: NONE, near: null }, { ...earth(), gm: 0 }, OURS), b = await makeBubble(), box: V3 = [1, 2, 4], kg = 12;
  b.add(thing({ shapes: [{ shape: { box }, at: NONE, facing: [0, 0, 0, 1] }], kg, spin: [0.01, 5, 0.01] })); // about its middle axis
  const inertia = [(box[1] ** 2 + box[2] ** 2), (box[0] ** 2 + box[2] ** 2), (box[0] ** 2 + box[1] ** 2)] as V3; // x kg / 12, and kg is 12
  const spun = () => { const { facing, spin } = b.bodies()[0], w = back(facing, spin); return { L: turn(facing, [w[0] * inertia[0], w[1] * inertia[1], w[2] * inertia[2]]), E: w[0] ** 2 * inertia[0] + w[1] ** 2 * inertia[1] + w[2] ** 2 * inertia[2], up: turn(facing, [0, 1, 0])[1] }; };
  const was = spun(); let flips = 0, side = 1; for (let k = 0; k < 3600; k++) { b.step(o, STEP); const { up } = spun(); if (up * side < -0.5) { side = -side; flips++; } }
  const now = spun(); expect(flips).toBeGreaterThan(5); expect(size(add(now.L, was.L, -1)) / size(was.L)).toBeLessThan(1e-6); expect(Math.abs(now.E / was.E - 1)).toBeLessThan(1e-4);
});

test('a ground bubble starts below 2 km and under 100 m/s over the ground', () => {
  const orb = earth(), at = add(orb.at, [0, orb.radius + 2300, 0]), over = add(orb.v, cross(orb.spin, [0, orb.radius + 2300, 0]));
  expect(low({ at, v: add(over, [0, -90, 0]) }, orb, 400)).toBe(true); expect(low({ at, v: over }, orb, 0)).toBe(false); expect(low({ at, v: add(over, [0, -110, 0]) }, orb, 400)).toBe(false); expect(low({ at, v: orb.v }, orb, 400)).toBe(false);
  // Once it stands, it takes more to lift it off again.
  expect(low({ at, v: add(over, [0, -110, 0]) }, orb, 400, true)).toBe(true); expect(low({ at, v: add(over, [0, -160, 0]) }, orb, 400, true)).toBe(false);
});

test('a flat hull and a thing without mass are refused', async () => {
  const b = await makeBubble(); expect(() => b.add(thing({ kg: 0 }))).toThrow(); expect(() => b.add(thing({ shapes: [] }))).toThrow(); expect(() => b.add(thing({ shapes: [{ shape: { hull: Float32Array.of(0, 0, 0, 1, 0, 0) }, at: NONE, facing: [0, 0, 0, 1] }] }))).toThrow(); expect(b.bodies()).toEqual([]);
});

/** A flat floor that leans by this angle: the pull does the leaning. */
const slope = (g: number, angle: number) => { const o = flat(g); o.pull = () => [g * Math.sin(angle), 0, -g * Math.cos(angle)]; return o; };

test('a slow start is still a start: weak slopes get things moving, and what is past its balance point falls over', async () => {
  const deg = Math.PI / 180, roll = async (g: number, angle: number, o: Partial<Body>, seconds: number) => { const b = await makeBubble(), s = slope(g, angle * deg); b.add(thing(o)); for (let k = 0; k < seconds * 60; k++) b.step(s, STEP); return b.bodies()[0]; };
  for (const [g, angle] of [[1.62, 5], [1.62, 2], [9.81, 0.5]]) { const m = await roll(g, angle, { shapes: ball(0.5), at: [0, 0, 0.5] }, 8), exact = (5 / 7) * g * Math.sin(angle * deg) * 32; expect(Math.abs(m.at[0] / exact - 1), `ball, ${g} m/s2, ${angle} degrees`).toBeLessThan(0.05); }
  const ice = await roll(1.62, 8, { stuff: 'ice', at: [0, 0, 0.5] }, 8); expect(Math.abs(ice.at[0] / (1.62 * (Math.sin(8 * deg) - 0.05 * Math.cos(8 * deg)) * 32) - 1)).toBeLessThan(0.1);
  // A slab 2 m high and 0.2 m wide balances at 5.71 degrees. This one leans 6.01.
  const lean = 6.01 * deg, slab = await roll(9.81, 0, { shapes: [{ shape: { box: [0.2, 1, 2] }, at: NONE, facing: [0, 0, 0, 1] }], facing: [0, Math.sin(lean / 2), 0, Math.cos(lean / 2)], at: [0, 0, Math.cos(lean) + 0.1 * Math.sin(lean)] }, 6); expect(turn(slab.facing, [0, 0, 1])[2]).toBeLessThan(0.1);
});

test('loose things hit each other and thin plates at every speed below 300 m/s', async () => {
  const d = dice(5), b = await makeBubble(), o = flat(0); o.patches = () => []; let through = 0;
  for (const [r, v] of [[0.02, 5], [0.02, 20], [0.1, 20], [0.5, 50], [0.5, 200], [0.5, 290]]) for (let k = 0; k < 25; k++) {
    const far = r + v * (0.1 + 0.05 * d.next()); b.add(thing({ shapes: ball(r), kg: 1, at: [-far, 0, 0], v: [v, 0, 0] })); b.add(thing({ shapes: ball(r), kg: 1, at: [far, 0, 0], v: [-v, 0, 0] }));
    for (let s = 0; s < 20; s++) b.step(o, STEP); const [p, q] = b.bodies(); if (p.at[0] > q.at[0]) through++; expect(Math.abs(p.v[0] + q.v[0])).toBeLessThan(1e-4 * v); b.take(p.id); b.take(q.id);
  }
  for (const v of [5, 20, 250]) for (let k = 0; k < 25; k++) {
    b.add(thing({ shapes: [{ shape: { box: [0.005, 1, 1] }, at: NONE, facing: [0, 0, 0, 1] }], kg: 40 })); b.add(thing({ shapes: ball(0.01), kg: 0.03, at: [-v * (0.1 + 0.05 * d.next()), 0.1, 0.1], v: [v, 0, 0] }));
    for (let s = 0; s < 20; s++) b.step(o, STEP); const [plate, pebble] = b.bodies(); if (pebble.at[0] > plate.at[0]) through++; b.take(plate.id); b.take(pebble.id);
  }
  expect(through).toBe(0);
});

test('a very fast thing and a slower one share their push fairly', async () => {
  const d = dice(9), b = await makeBubble(), o = flat(0); o.patches = () => []; let worst = 0;
  for (const [v, w] of [[400, -50], [1000, -200], [310, -290]]) for (let k = 0; k < 150; k++) {
    const gap = (v - w) * STEP * (2 + 2 * d.next()); b.add(thing({ shapes: ball(0.1), kg: 1, at: [-gap, 0, 0], v: [v, 0, 0] })); b.add(thing({ shapes: ball(0.1), kg: 1, v: [w, 0, 0] }));
    for (let s = 0; s < 10; s++) b.step(o, STEP); const [p, q] = b.bodies(); worst = Math.max(worst, Math.abs(p.v[0] + q.v[0] - v - w) / (v - w)); b.take(p.id); b.take(q.id);
  }
  expect(worst).toBeLessThan(1e-4);
});

test('taking away a sleeping thing right after the middle moved harms nothing, and shapes with no size are refused', async () => {
  const b = await makeBubble(), o = flat(G), one = b.add(thing({ at: [0, 0, 0.5] })); b.add(thing({ at: [5, 0, 0.5] })); for (let k = 0; k < 120; k++) b.step(o, STEP); expect(b.awake()).toBe(0);
  b.move([10, 0, 0], NONE); o.shift([10, 0, 0], NONE); b.take(one); for (let k = 0; k < 60; k++) b.step(o, STEP); expect(b.bodies().length).toBe(1); expect(b.bodies()[0].at[0]).toBeCloseTo(-5, 3);
  for (const shape of [{ box: [1, 1, 0] as V3 }, { ball: 0 }, { tube: [0, 1] as [number, number] }]) expect(() => b.add(thing({ shapes: [{ shape, at: NONE, facing: [0, 0, 0, 1] }] }))).toThrow('size'); expect(b.bodies().length).toBe(1);
});
