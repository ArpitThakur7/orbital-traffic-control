import type { Patch, Turn, V3 } from '../sim.ts';
import { finest, heightAt, relief, spacing, survey, type Recipe } from './shape.ts';

/** Points along one side of a tile. */
export const SIDE = 65;
const N = SIDE - 1, ALL = SIDE * SIDE, RIM = 4 * N, EDGE = 2, WIDE = SIDE + 2 * EDGE;

export interface Tile {
  key: number; /** metres from the planet's centre, in the planet's own turning axes */ middle: V3;
  /** Relative to middle. 65 x 65 points of ground, then the bottom of the skirt. */ points: Float32Array<ArrayBuffer>;
  /** Four 16-bit numbers a point, the last one unused. */ normals: Int16Array<ArrayBuffer>; /** Red, green, blue at twice their strength, then how sandy, 0 to 255. */ colours: Uint8Array<ArrayBuffer>;
  /** How many metres higher each point is than the tile one level coarser, and that one's light and colour there. */ old: Float32Array<ArrayBuffer>; oldNormals: Int16Array<ArrayBuffer>; oldColours: Uint8Array<ArrayBuffer>;
  /** The ground. Shared by all tiles. */ index: Uint32Array; /** The curtain that hides cracks. Never solid. */ skirt: Uint32Array;
  /** Lowest and highest ground, metres above the planet's radius. */ low: number; high: number;
}

/** Point numbers around the edge, turning left seen from above. */
const rim = Array.from({ length: RIM }, (_, i) => { const k = i % N; return i < N ? k : i < 2 * N ? k * SIDE + N : i < 3 * N ? N * SIDE + N - k : (N - k) * SIDE; });
export const INDEX = Uint32Array.from({ length: N * N }, (_, q) => q + Math.floor(q / N)).reduce((all, a, q) => { all.set([a, a + 1, a + SIDE + 1, a, a + SIDE + 1, a + SIDE], q * 6); return all; }, new Uint32Array(N * N * 6));
export const SKIRT = Uint32Array.from(rim.flatMap((a, i) => { const j = (i + 1) % RIM; return [a, ALL + i, rim[j], rim[j], ALL + i, ALL + j]; }));

// A key is one whole number: side of the cube, level, and place on that side. Level 0 is a whole side, each level halves it.
const K = 2 ** 20;
export const keyOf = (face: number, level: number, x: number, y: number) => ((face * 32 + level) * K + x) * K + y;
export const partsOf = (key: number) => { const y = key % K, a = (key - y) / K, x = a % K, b = (a - x) / K; return [Math.floor(b / 32), b % 32, x, y] as const; };
/** The tile one level coarser, or -1. */
export const above = (key: number) => { const [f, l, x, y] = partsOf(key); return l ? keyOf(f, l - 1, x >> 1, y >> 1) : -1; };
export const kids = (key: number) => { const [f, l, x, y] = partsOf(key); return [keyOf(f, l + 1, x * 2, y * 2), keyOf(f, l + 1, x * 2 + 1, y * 2), keyOf(f, l + 1, x * 2, y * 2 + 1), keyOf(f, l + 1, x * 2 + 1, y * 2 + 1)]; };

/** For each side of the cube: outwards, along x and along y, as axis numbers and signs. */
const FACES = [[0, 1, 1, 2], [0, -1, 2, 1], [1, 1, 2, 0], [1, -1, 0, 2], [2, 1, 0, 1], [2, -1, 1, 0]] as const;
/** Evens out the size of tiles between the middle of a side and its corners. 1 stays exactly 1, so the sides of the cube still meet. */
const warp = (t: number) => t * (0.78125 + 0.21875 * t * t);
/** A place on the cube. Over the edge (a or b beyond 1) it carries on down the next side, onto that side's own points. */
function onCube(face: number, a: number, b: number): V3 {
  const [n, sign, u, v] = FACES[face], p: V3 = [0, 0, 0]; let c = 1;
  if (a > 1 || a < -1) { c = warp(2 - Math.abs(a)); a = a > 0 ? 1 : -1; } if (b > 1 || b < -1) { c = warp(2 - Math.abs(b)); b = b > 0 ? 1 : -1; }
  p[n] = sign * c; p[u] = warp(a); p[v] = warp(b); return p;
}
/** The tile that holds a direction. */
function find(p: V3, level: number) {
  const x = Math.abs(p[0]), y = Math.abs(p[1]), z = Math.abs(p[2]), n = x >= y && x >= z ? 0 : y >= z ? 1 : 2, face = n * 2 + (p[n] < 0 ? 1 : 0), [, , u, v] = FACES[face], long = Math.abs(p[n]);
  const along = (c: number) => { let k = 0; for (let l = 1; l <= level; l++) k = k * 2 + (c >= warp((2 * k + 1) / 2 ** (l - 1) - 1) ? 1 : 0); return k; };
  return keyOf(face, level, along(p[u] / long), along(p[v] / long));
}
/** The four neighbours of the same level. */
export function beside(key: number) {
  const [f, l, x, y] = partsOf(key), end = 2 ** l;
  return ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([i, j]) => { const a = x + i, b = y + j; return a >= 0 && b >= 0 && a < end && b < end ? keyOf(f, l, a, b) : find(onCube(f, (2 * a + 1) / end - 1, (2 * b + 1) / end - 1), l); });
}

export function makeTile(recipe: Recipe, key: number): Tile {
  const [face, level, x, y] = partsOf(key), R = recipe.radius, gap = spacing(R, level), cells = N * 2 ** level, param = (k: number, i: number) => (2 * (k * N + i)) / cells - 1;
  // Places are rounded to a grid so fine that nobody sees it and so coarse that 32 bits hold them exactly. That is why two tiles agree on their shared edge to the last bit.
  let grain = 2 ** -17; while (grain * 65536 < gap) grain *= 2;
  const round = (v: number) => Math.floor(v / grain + 0.5) * grain;
  const unit = (p: V3) => { const l = Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]); p[0] /= l; p[1] /= l; p[2] /= l; return p; };
  const mid = unit(onCube(face, param(x, N / 2), param(y, N / 2))); let reach = 0;
  for (const i of [-EDGE, N + EDGE]) for (const j of [-EDGE, N + EDGE]) { const c = unit(onCube(face, param(x, i), param(y, j))), a = c[0] - mid[0], b = c[1] - mid[1], d = c[2] - mid[2]; reach = Math.max(reach, Math.sqrt(a * a + b * b + d * d)); }
  const land = survey(recipe, mid[0], mid[1], mid[2], reach * R * 1.03 + gap, level), all = WIDE * WIDE, way = new Float64Array(all * 3), now = new Float64Array(all * 3), was = new Float64Array(all * 3), look = new Float32Array(all * 4); let low = Infinity, high = -Infinity;
  const spot = (i: number, j: number) => (j + EDGE) * WIDE + i + EDGE, [n, sign, u, v] = FACES[face], d: V3 = [0, 0, 0];
  const line = (k: number) => Float64Array.from({ length: WIDE * 2 }, (_, i) => { const t = param(k, (i >> 1) - EDGE), over = t > 1 || t < -1; return i & 1 ? (over ? warp(2 - Math.abs(t)) : 1) : over ? (t > 0 ? 1 : -1) : warp(t); }), across = line(x), along = line(y); // onCube, worked out once for each row
  // Two more rings of points than the tile has, for the slopes at its edge: one for its own, two for the coarser tile's.
  for (let j = -EDGE; j < SIDE + EDGE; j++) for (let i = -EDGE; i < SIDE + EDGE; i++) {
    const beyond = i < 0 || i > N, off = j < 0 || j > N; if (beyond && off) continue;
    const at = spot(i, j), o = at * 3, a = (i + EDGE) * 2, b = (j + EDGE) * 2; d[n] = sign * across[a + 1] * along[b + 1]; d[u] = across[a]; d[v] = along[b]; unit(d); const h = land.at(d[0], d[1], d[2]), before = level ? land.old : h;
    for (let c = 0; c < 3; c++) { way[o + c] = d[c]; now[o + c] = round(d[c] * (R + h)); was[o + c] = d[c] * (R + before); }
    look[at * 4] = land.cover; look[at * 4 + 1] = land.fresh; look[at * 4 + 2] = level ? land.oldCover : land.cover; look[at * 4 + 3] = level ? land.oldFresh : land.fresh; if (!beyond && !off) { if (h < low) low = h; if (h > high) high = h; }
  }
  const m = spot(N / 2, N / 2) * 3, middle: V3 = [now[m], now[m + 1], now[m + 2]], size = ALL + RIM;
  const points = new Float32Array(size * 3), normals = new Int16Array(size * 4), oldNormals = new Int16Array(size * 4), colours = new Uint8Array(size * 4), oldColours = new Uint8Array(size * 4), old = new Float32Array(size);
  /** Which way the ground faces, from the points `step` to each side. Gives back how level it is, 1 for flat. */
  const lean = (from: Float64Array, s: number, step: number, into: Int16Array, at: number) => {
    const o = s * 3, r = o + 3 * step, l = o - 3 * step, t = o + WIDE * 3 * step, b = o - WIDE * 3 * step, ux = from[r] - from[l], uy = from[r + 1] - from[l + 1], uz = from[r + 2] - from[l + 2], vx = from[t] - from[b], vy = from[t + 1] - from[b + 1], vz = from[t + 2] - from[b + 2];
    const a = uy * vz - uz * vy, c = uz * vx - ux * vz, d = ux * vy - uy * vx, n = 1 / Math.sqrt(a * a + c * c + d * d); into[at] = short(a * n); into[at + 1] = short(c * n); into[at + 2] = short(d * n);
    return (a * way[o] + c * way[o + 1] + d * way[o + 2]) * n;
  };
  // The coarser tile has only every second point. Those first, then the ones between, which lie on its edges and diagonals.
  for (let j = 0; j <= N; j += 2) for (let i = 0; i <= N; i += 2) { const at = (j * SIDE + i) * 4, s = spot(i, j); paint(recipe, look[s * 4 + 2], look[s * 4 + 3], level ? lean(was, s, 2, oldNormals, at) : lean(now, s, 1, oldNormals, at), oldColours, at); }
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const at = j * SIDE + i, s = spot(i, j), o = s * 3, i0 = i - (i & 1), j0 = j - (j & 1), i1 = i + (i & 1), j1 = j + (j & 1); for (let c = 0; c < 3; c++) points[at * 3 + c] = now[o + c] - middle[c];
    paint(recipe, look[s * 4], look[s * 4 + 1], lean(now, s, 1, normals, at * 4), colours, at * 4);
    const p = spot(i0, j0) * 3, q = spot(i1, j1) * 3; if (level) for (let c = 0; c < 3; c++) old[at] += (now[o + c] - (was[p + c] + was[q + c]) / 2) * way[o + c];
    if ((i | j) & 1) { const a = (j0 * SIDE + i0) * 4, b = (j1 * SIDE + i1) * 4; for (let c = 0; c < 4; c++) { oldNormals[at * 4 + c] = (oldNormals[a + c] + oldNormals[b + c]) >> 1; oldColours[at * 4 + c] = (oldColours[a + c] + oldColours[b + c]) >> 1; } }
  }
  rim.forEach((top, i) => {
    const at = ALL + i, o = spot(top % SIDE, Math.floor(top / SIDE)) * 3; for (let c = 0; c < 3; c++) points[at * 3 + c] = points[top * 3 + c] - way[o + c] * gap * 4;
    old[at] = old[top]; for (const a of [normals, oldNormals, colours, oldColours]) a.copyWithin(at * 4, top * 4, top * 4 + 4);
  });
  return { key, middle, points, normals, colours, old, oldNormals, oldColours, index: INDEX, skirt: SKIRT, low, high };
}

const short = (v: number) => (v < 0 ? -Math.floor(-v * 32767 + 0.5) : Math.floor(v * 32767 + 0.5));
const byte = (v: number) => (v <= 0 ? 0 : v >= 1 ? 255 : Math.floor(v * 255 + 0.5));
/** Share of sunlight each point sends back, doubled so that dark ground keeps enough steps. flat: 1 on level ground, 0 on a wall. */
function paint({ kind }: Recipe, cover: number, fresh: number, flat: number, out: Uint8Array, at: number) {
  const steep = Math.min(1, (1 - flat) * (kind === 'hills' ? 12 : 5)); // 1 from about 24 degrees, where sand no longer lies, or 37
  if (kind === 'airless') { const b = 2 * (0.135 - 0.07 * cover + 0.17 * fresh + 0.05 * steep); out[at] = byte(b); out[at + 1] = byte(b * 0.97); out[at + 2] = byte(b * 0.91); out[at + 3] = byte(1 - steep); return; }
  const sand = cover * (1 - steep), rock = 0.75 + 0.5 * fresh;
  out[at] = byte(2 * (0.2 * rock * (1 - sand) + 0.41 * sand)); out[at + 1] = byte(2 * (0.13 * rock * (1 - sand) + 0.3 * sand)); out[at + 2] = byte(2 * (0.08 * rock * (1 - sand) + 0.19 * sand)); out[at + 3] = byte(sand);
}

/** Turns a direction from an object's own axes into the axes it sits in. */
export function turned([x, y, z, w]: Turn, [a, b, c]: V3): V3 { const p = 2 * (y * c - z * b), q = 2 * (z * a - x * c), r = 2 * (x * b - y * a); return [a + w * p + y * r - z * q, b + w * q + z * p - x * r, c + w * r + x * q - y * p]; }

/** The drawn triangles as solid ground for a bubble. at and facing: the bubble's middle and axes, in the planet's own axes (where the ground stands still). */
export function patchOf(tile: Tile, at: V3, facing: Turn): Patch {
  const points = new Float32Array(ALL * 3), back: Turn = [-facing[0], -facing[1], -facing[2], facing[3]], off = tile.middle.map((c, i) => c - at[i]);
  for (let i = 0; i < ALL * 3; i += 3) points.set(turned(back, [off[0] + tile.points[i], off[1] + tile.points[i + 1], off[2] + tile.points[i + 2]]), i);
  return { id: String(tile.key), points, index: tile.index };
}

/** The finest tiles under a point, and under everything within `reach` metres of it (less than a tile, about 45 m). */
export function under(recipe: Recipe, p: V3, reach = 20): number[] {
  const level = finest(recipe), l = Math.sqrt(p[0] ** 2 + p[1] ** 2 + p[2] ** 2), [x, y, z] = p.map((c) => (c / l) * recipe.radius), s = Math.abs(z) < 0.8 * recipe.radius ? [-y, x, 0] : [0, -z, y], n = Math.sqrt(s[0] ** 2 + s[1] ** 2 + s[2] ** 2), [a, b, c] = s.map((v) => v / n);
  const e = [(y * c - z * b) / recipe.radius, (z * a - x * c) / recipe.radius, (x * b - y * a) / recipe.radius], keys = new Set<number>();
  for (const i of [0, -reach, reach]) for (const j of [0, -reach, reach]) keys.add(find([x + a * i + e[0] * j, y + b * i + e[1] * j, z + c * i + e[2] * j], level));
  return [...keys];
}

/**
 * The tiles to draw for an eye (metres from the planet's centre, its own axes), nearest first. Together they cover the ball once, and neighbours differ by one level at most.
 * hold: places that need the finest ground however far away the eye is. detail: a tile is split when it is nearer than this many times its own width.
 */
export function pick(recipe: Recipe, eye: V3, hold: V3[] = [], detail = 2): number[] {
  const R = recipe.radius, deep = finest(recipe), out = Math.sqrt(eye[0] ** 2 + eye[1] ** 2 + eye[2] ** 2), [low, peak] = relief(recipe), base = R + low, top = R + peak, ground = R + heightAt(recipe, eye[0], eye[1], eye[2]), up = Math.max(0, out - ground);
  const horizon = Math.sqrt(Math.max(0, out * out - base * base)) + Math.sqrt(top * top - base * base), dip = Math.sqrt(Math.max(0, out * out - ground * ground)), leaves = new Map<number, number>(), split = new Set<number>(), must = new Set<number>(); // past horizon even the highest peak is out of sight, and past dip only peaks show
  for (const p of hold) for (let key of under(recipe, p)) while ((key = above(key)) >= 0) must.add(key);
  const width = (level: number) => N * spacing(R, level), away = (key: number) => {
    const [f, l, x, y] = partsOf(key), c = onCube(f, (2 * x + 1) / 2 ** l - 1, (2 * y + 1) / 2 ** l - 1), k = ground / Math.sqrt(c[0] ** 2 + c[1] ** 2 + c[2] ** 2);
    return Math.sqrt((c[0] * k - eye[0]) ** 2 + (c[1] * k - eye[1]) ** 2 + (c[2] * k - eye[2]) ** 2) - 0.85 * width(l); // to the nearest point, or less than nothing right above the tile
  };
  const walk = (key: number, level: number) => { const own = away(key), d = Math.max(up, own); if (level < deep && ((d < detail * width(level) * (d > dip ? 0.6 : 1) && d < horizon) || must.has(key))) { split.add(key); for (const k of kids(key)) walk(k, level + 1); } else leaves.set(key, own); };
  for (let f = 0; f < 6; f++) walk(keyOf(f, 0, 0, 0), 0);
  for (const todo = [...leaves.keys()]; todo.length;) {
    const key = todo.pop()!; if (!leaves.has(key)) continue;
    for (const next of beside(key)) while (!leaves.has(next) && !split.has(next)) { // a coarser tile lies there
      let over = above(next); if (leaves.has(over)) break; while (!leaves.has(over)) over = above(over);
      leaves.delete(over); split.add(over); for (const k of kids(over)) { leaves.set(k, away(k)); todo.push(k); }
    }
  }
  return [...leaves].sort((a, b) => a[1] - b[1] || a[0] - b[0]).map(([key]) => key);
}
