import { expect, test } from 'vitest';
import type { Turn, V3 } from '../shared/sim.ts';
import { dice } from '../shared/breakup.ts';
import { cratersNear, finest, heightAt, relief, type Recipe } from '../shared/ground/shape.ts';
import { INDEX, SIDE, SKIRT, above, beside, keyOf, makeTile, partsOf, patchOf, pick, under, type Tile } from '../shared/ground/tiles.ts';

const moon: Recipe = { seed: 7, radius: 1737400, kind: 'airless' }, desert: Recipe = { seed: 11, radius: 6378137, kind: 'hills' };
const both = [moon, desert], N = SIDE - 1, last = (r: Recipe) => 2 ** finest(r) - 1;
/** Exact place of a tile's point, in the planet's axes. */
const point = (t: Tile, i: number): V3 => [t.middle[0] + t.points[i * 3], t.middle[1] + t.points[i * 3 + 1], t.middle[2] + t.points[i * 3 + 2]];
const print = (t: Tile) => { let h = 0x811c9dc5; for (const a of [new Float64Array([...t.middle, t.low, t.high]), t.points, t.normals, t.colours, t.old, t.oldNormals, t.oldColours]) for (const b of new Uint8Array(a.buffer)) h = Math.imul(h ^ b, 16777619); return (h >>> 0).toString(16); };
const far = (a: V3, b: V3) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
const way = (x: number, y: number, z: number, long: number): V3 => { const n = long / Math.sqrt(x * x + y * y + z * z); return [x * n, y * n, z * n]; };

test('the same key gives the same tile, bit for bit, here and in every browser', () => {
  const keys = (r: Recipe) => [keyOf(0, 0, 0, 0), keyOf(4, 7, 100, 3), keyOf(3, finest(r), last(r), 12345)];
  const got = both.map((r) => keys(r).map((k) => print(makeTile(r, k))));
  expect(both.map((r) => keys(r).map((k) => print(makeTile(r, k))))).toEqual(got);
  expect(got).toMatchInlineSnapshot(`
    [
      [
        "62461fc3",
        "2d479d26",
        "77fa3f80",
      ],
      [
        "70a95f08",
        "3a39a4b0",
        "b47b6cbe",
      ],
    ]
  `);
});

test('points are about 1 m apart at the finest level, on any size of world', () => {
  for (const radius of [900, 20e3, 252e3, 1737400, 6378137, 11e6, 25e6]) {
    const r: Recipe = { seed: 1, radius, kind: 'airless' }, t = makeTile(r, under(r, way(0.3, -0.5, 0.7, radius))[0]), gap = far(point(t, SIDE * 32 + 32), point(t, SIDE * 32 + 33));
    expect(gap).toBeGreaterThan(0.6); expect(gap).toBeLessThan(1.7);
  }
});

test('neighbours of the same level share their edges exactly, across the corners of the cube too', () => {
  for (const r of both) for (const level of [0, 1, 6, finest(r)]) {
    const end = 2 ** level - 1, mid = end >> 1;
    for (const [x, y] of [[0, 0], [end, end], [mid, 0], [mid, mid]]) for (const face of [0, 1, 4]) {
      const key = keyOf(face, level, x, y), a = makeTile(r, key);
      for (const next of beside(key)) {
        const b = makeTile(r, next), spots = new Map(Array.from({ length: SIDE * SIDE }, (_, i) => [point(b, i).join(), i])); let same = 0, tilt = 0;
        for (let i = 0; i < SIDE * SIDE; i++) { const j = spots.get(point(a, i).join()); if (j === undefined) continue; same++; if ([0, 1, 2].some((c) => a.normals[i * 4 + c] !== b.normals[j * 4 + c])) tilt++; }
        expect(same).toBe(SIDE); expect(tilt).toBeLessThanOrEqual(2); // only the eight corners of the cube, where three tiles meet, may be lit a little differently
      }
    }
  }
}, 60e3);

test('heights in a tile are the heights of the ground', () => {
  for (const r of both) for (const level of [0, 5, 11, finest(r)]) {
    const t = makeTile(r, keyOf(2, level, (2 ** level - 1) >> 1, 0)); let low = Infinity, high = -Infinity;
    for (let i = 0; i < SIDE * SIDE; i += 7) { const p = point(t, i), h = Math.sqrt(p[0] ** 2 + p[1] ** 2 + p[2] ** 2) - r.radius; expect(Math.abs(h - heightAt(r, ...p, level))).toBeLessThan((r.radius / 2 ** level) * 1e-6); low = Math.min(low, h); high = Math.max(high, h); }
    expect(low).toBeGreaterThan(t.low - 1); expect(high).toBeLessThan(t.high + 1);
  }
});

test('nothing on a world is lower or higher than relief says', () => {
  for (const r of [...both, { ...moon, seed: 3 }, { ...desert, seed: 5 }, { seed: 2, radius: 3389500, kind: 'hills' }, { seed: 2, radius: 252e3, kind: 'airless' }] as Recipe[]) {
    const d = dice(9), [low, high] = relief(r); let least = Infinity, most = -Infinity; for (let i = 0; i < 3000; i++) { const h = heightAt(r, d.next() - 0.5, d.next() - 0.5, d.next() - 0.5, 10); least = Math.min(least, h); most = Math.max(most, h); }
    expect(least).toBeGreaterThan(low); expect(most).toBeLessThan(high);
  }
});

test('solid ground is the triangles you see, within 1 mm, 6,378 km from the centre', () => {
  const at = way(0.36, 0.48, -0.8, 6378137), t = makeTile(desert, under(desert, at)[0]), f = Math.fround;
  const q: Turn = [0.18257418583505536, 0.3651483716701107, 0.5477225575051661, 0.7302967433402214], [x, y, z, w] = q;
  const turn = ([a, b, c]: V3): V3 => { const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a); return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx]; };
  // The bubble's middle is 2 km away and faces another way than the planet. Both are given in the planet's own axes.
  const middle: V3 = [at[0] + 1200, at[1] - 900, at[2] + 1300], patch = patchOf(t, middle, q), back = turn([1, 0, 0]);
  expect(patch.index).toBe(t.index); expect(patch.points.length).toBe(SIDE * SIDE * 3); expect(Math.hypot(...back)).toBeCloseTo(1, 12);
  // What the graphics card does: the tile's place next to the camera and its points, in 32 bits. The camera is 2 m above the tile's middle.
  const camera: V3 = [t.middle[0] + 1, t.middle[1] - 1, t.middle[2] - 1.5], shift = [0, 1, 2].map((c) => f(t.middle[c] - camera[c])); let worst = 0;
  for (let i = 0; i < SIDE * SIDE; i++) { const p = turn([0, 1, 2].map((c) => patch.points[i * 3 + c]) as V3); worst = Math.max(worst, ...[0, 1, 2].map((c) => Math.abs(f(f(t.points[i * 3 + c]) + shift[c]) + camera[c] - middle[c] - p[c]))); }
  expect(worst).toBeLessThan(1e-3); console.log('worst gap between drawn and solid ground', worst, 'm');
});

test('skirts hang under the edges and are never part of the solid ground', () => {
  const t = makeTile(moon, keyOf(0, 9, 5, 5)), out = (i: number) => { const p = point(t, i); return Math.sqrt(p[0] ** 2 + p[1] ** 2 + p[2] ** 2); };
  expect(INDEX.length).toBe(N * N * 6); expect(INDEX.reduce((a, b) => Math.max(a, b))).toBe(SIDE * SIDE - 1); expect(t.index).toBe(INDEX); expect(t.skirt).toBe(SKIRT);
  expect(new Set(SKIRT).size).toBe(8 * N); let least = Infinity;
  for (const i of new Set(SKIRT)) if (i >= SIDE * SIDE) { let near = Infinity, top = 0; for (const j of new Set(SKIRT)) if (j < SIDE * SIDE) { const d = far(point(t, i), point(t, j)); if (d < near) { near = d; top = j; } } least = Math.min(least, out(top) - out(i)); }
  expect(least).toBeGreaterThan(far(point(t, 0), point(t, 1)));
  // Seen from outside every triangle turns the same way.
  for (let k = 0; k < INDEX.length; k += 3) { const [a, b, c] = [0, 1, 2].map((j) => point(t, INDEX[k + j])), u = b.map((v, i) => v - a[i]), v = c.map((w, i) => w - a[i]); expect(a[0] * (u[1] * v[2] - u[2] * v[1]) + a[1] * (u[2] * v[0] - u[0] * v[2]) + a[2] * (u[0] * v[1] - u[1] * v[0])).toBeGreaterThan(0); }
});

test('before it settles, a tile has the shape, the light and the colours of the coarser one it replaces', () => {
  for (const r of both) for (const level of [3, finest(r)]) {
    const x = 2 ** level - 2, t = makeTile(r, keyOf(5, level, x, 1)), up = makeTile(r, keyOf(5, level - 1, x / 2, 0)), gap = (r.radius * Math.PI) / 2 / N / 2 ** level;
    for (let v = 0; v <= N; v += 2) for (let u = 0; u <= N; u += 2) {
      const i = v * SIDE + u, p = point(t, i), n = Math.sqrt(p[0] ** 2 + p[1] ** 2 + p[2] ** 2), was = p.map((c) => c * (1 - t.old[i] / n)) as V3; // old: how much higher this point is than it was
      const j = (v / 2 + N / 2) * SIDE + u / 2; expect(far(was, point(up, j))).toBeLessThan(gap * 1e-3);
      for (let c = 0; c < 4; c++) { expect(Math.abs(t.oldNormals[i * 4 + c] - up.normals[j * 4 + c])).toBeLessThan(33); expect(Math.abs(t.oldColours[i * 4 + c] - up.colours[j * 4 + c])).toBeLessThanOrEqual(1); }
    }
  }
});

const eyes = (r: Recipe) => [
  ...[[0, 0, 1], [0, 0, -1], [1, 1, 1], [-1, 1, -1], [1, 1, 0], [0.2, -0.9, 0.4], [-0.6, 0.5, 0.33]].flatMap(([x, y, z]) => [2, 900, 40e3, 3 * r.radius].map((up) => way(x, y, z, r.radius + heightAt(r, x, y, z) + up))),
];

test('the tiles picked cover the whole ball once, and neighbours are at most one level apart', () => {
  let most = 0;
  for (const r of both) for (const eye of eyes(r)) {
    const keys = pick(r, eye), set = new Set(keys); let area = 0;
    expect(set.size).toBe(keys.length); most = Math.max(most, keys.length);
    for (const key of keys) {
      const [face, level, x, y] = partsOf(key); area += 4 ** -level;
      for (let l = level - 1; l >= 0; l--) expect(set.has(keyOf(face, l, Math.floor(x / 2 ** (level - l)), Math.floor(y / 2 ** (level - l))))).toBe(false); // nothing lies over anything else
      for (const next of beside(key)) { let k = next; while (k >= 0 && !set.has(k)) k = above(k); if (k >= 0) expect(level - partsOf(k)[1]).toBeLessThanOrEqual(1); }
    }
    expect(area).toBe(6);
    if (far(eye, [0, 0, 0]) < r.radius + heightAt(r, ...eye) + 10) { for (const k of under(r, eye)) expect(set.has(k)).toBe(true); expect(keys.indexOf(under(r, eye, 0)[0])).toBeLessThan(4); } // the ground right below is at its finest, and comes first
  }
  console.log('most tiles for one view', most);
}, 60e3);

test('ground under something resting stays finest, however far away the eye is', () => {
  const thing = way(0.2, 0.7, -0.3, desert.radius), eye = way(0.21, 0.7, -0.3, desert.radius + 30e3), set = new Set(pick(desert, eye, [thing]));
  expect(pick(desert, eye).some((k) => partsOf(k)[1] === finest(desert))).toBe(false);
  for (const k of under(desert, thing)) expect(set.has(k)).toBe(true);
});

test('the tiles under a point hold that point, and those next to it when it is near an edge', () => {
  for (const r of both) {
    const level = finest(r), mid = 2 ** (level - 1), t = makeTile(r, keyOf(1, level, mid, 77)), inside = point(t, SIDE * 32 + 32), corner = point(t, 0), cube = way(1, -1, 1, r.radius);
    expect(under(r, inside, 5)).toEqual([keyOf(1, level, mid, 77)]);
    expect(under(r, corner, 5).sort()).toEqual([[mid, 77], [mid - 1, 77], [mid, 76], [mid - 1, 76]].map(([x, y]) => keyOf(1, level, x, y)).sort());
    expect(under(r, cube, 5).length).toBe(3);
  }
});

test('craters follow the real size law: four times as many each time the size halves', () => {
  // On old lunar ground the number of craters wider than D metres is 0.08 to 0.15 per D x D (Trask 1966, Gault 1970).
  const areaKm = 60e3, n = [2000, 4000, 8000, 16000].map((d) => { let count = 0; for (const [x, y, z] of [[0, 0, 1], [1, 0.2, 0.1], [0.5, 0.6, -0.6], [-1, 0.4, 0.8]]) count += cratersNear(moon, x, y, z, areaKm).filter((c) => c.wide > d && c.wide < 32e3).length; return count; });
  const share = 4 * Math.PI * areaKm ** 2, law = (d: number) => n[0] / share / (1 / d ** 2 - 1 / 32e3 ** 2);
  expect(law(2000)).toBeGreaterThan(0.08); expect(law(2000)).toBeLessThan(0.15);
  [2000, 4000, 8000, 16000].forEach((d, i) => { const want = law(2000) * share * (1 / d ** 2 - 1 / 32e3 ** 2); expect(Math.abs(n[i] - want)).toBeLessThan(4 * Math.sqrt(want)); });
  console.log('craters wider than 2, 4, 8, 16 km:', n.join(', '));
});

test('a world has the same average colour from far away and close by', () => {
  for (const r of both) {
    const mean = (level: number) => { let sum = 0, n = 0; for (let k = 0; k < 24; k++) { const t = makeTile(r, keyOf(k % 6, level, Math.floor((((k * 7919 + 37) % 1009) / 1009) * 2 ** level), Math.floor((((k * 104729 + 11) % 1013) / 1013) * 2 ** level))); for (let i = 0; i < SIDE * SIDE * 4; i += 4) { sum += t.colours[i]; n++; } } return sum / n; };
    const all = [2, 3, 4, 5, 6, 8].map(mean), middle = all.reduce((a, b) => a + b) / all.length; for (const m of all) expect(Math.abs(m / middle - 1), `${r.kind}: ${all.map((x) => x.toFixed(0))}`).toBeLessThan(0.08);
  }
});
