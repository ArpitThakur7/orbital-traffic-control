import { G, squeeze } from './matter.ts';

/**
 * How particles push and pull each other: smoothed-particle hydrodynamics with self-gravity. All particles weigh the same (kg) and reach equally far (reach, m).
 * Kernel: Wendland C2. Gravity comes from a Barnes and Hut tree, as if particles were points. Pairs closer than reach then swap that for the pull of smeared-out particles.
 * Everything inside runs in grid order: particles in the same cell, one reach wide, sit side by side in memory. The grid cells are also one level of the tree.
 * The work comes in shares, so several workers can each do some: sort, crowd(from, to), add up rho, state, pull(from, to), press, add up out. from and to are places in grid order.
 */
const BITS = 10, SIDE = 1 << BITS, FINE = 4, CELL = 6, WIDE = SIDE / FINE; // a grid cell is 4 x 4 x 4 of the finest boxes, 6 bits of the key
const LEAF = 10, GROUP = 32, OPEN = 0.55, NODE = 11;
/** Artificial viscosity (Monaghan 1997), switched down where matter shears but isn't squeezed (Balsara 1995). */
const THICK = 1.5;

const spread = (x: number) => { x = (x | (x << 16)) & 0x030000ff; x = (x | (x << 8)) & 0x0300f00f; x = (x | (x << 4)) & 0x030c30c3; return (x | (x << 2)) & 0x09249249; };
const gather = (k: number) => { let x = 0; for (let b = 0; b < BITS; b++) x |= ((k >>> (3 * b)) & 1) << b; return x; };

export type Forces = ReturnType<typeof forces>;
export function forces(n: number, kg: number, reach: number) {
  const key = new Uint32Array(n), order = new Uint32Array(n), key2 = new Uint32Array(n), order2 = new Uint32Array(n), count = new Uint32Array(SIDE);
  /** In grid order. is: pressure over density squared, speed of sound, density, share of viscosity. out: push x, y, z (m/s2), heating (W/kg), squeezing and turning x, y, z (kg/m3/s). */
  const x = new Float64Array(3 * n), v = new Float64Array(3 * n), rho = new Float64Array(n), is = new Float64Array(4 * n), out = new Float64Array(8 * n);
  // Grid cells: first particle of each, the box around its particles, and a table to find one by its key.
  let cells = 0, slots = 16; while (slots < 2 * n) slots *= 2;
  const first = new Uint32Array(n + 1), cellKey = new Uint32Array(n), box = new Float64Array(6 * n), table = new Int32Array(slots), around = new Uint32Array(13);
  // Tree nodes, parents before children. skip: the next node when this one is not opened. Groups are nodes that share one walk through the tree.
  let nodes = 0, groups = 0; const node = new Float64Array(2 * n * NODE), lo = new Uint32Array(2 * n), hi = new Uint32Array(2 * n), skip = new Uint32Array(2 * n), leaf = new Uint8Array(2 * n), group = new Uint32Array(n), near = new Float64Array(3 * n);
  // Pairs closer than reach: the partners of particle i are pair[begin[i]] to pair[begin[i + 1]].
  let some = 0, last = 0, pairs = 0, pair = new Uint32Array(64 * n); const begin = new Uint32Array(n + 1), reach2 = reach * reach, /** Keeps a particle's pull on itself at zero instead of infinity. */ DOT = 1e-12 * reach2;

  const axis = (p: number) => { const k = Math.floor((p * FINE) / reach) + SIDE / 2; return k < 0 ? 0 : k >= SIDE ? SIDE - 1 : k; };
  const find = (k: number) => { let h = Math.imul(k, 0x9e3779b1) & (slots - 1); while (table[h] >= 0) { if (cellKey[table[h]] === k) return table[h]; h = (h + 1) & (slots - 1); } return -1 - h; };

  /** Puts everything in grid order and builds the tree. at, speed: three numbers per particle, zero is the centre of the grid. */
  function sort(at: Float64Array, speed: Float64Array) {
    for (let i = 0; i < n; i++) { key[i] = spread(axis(at[3 * i])) | (spread(axis(at[3 * i + 1])) << 1) | (spread(axis(at[3 * i + 2])) << 2); order[i] = i; }
    let a = key, b = key2, oa = order, ob = order2;
    for (let shift = 0; shift < 3 * BITS; shift += BITS) {
      count.fill(0); for (let i = 0; i < n; i++) count[(a[i] >>> shift) & (SIDE - 1)]++;
      for (let k = 0, sum = 0; k < SIDE; k++) { const t = count[k]; count[k] = sum; sum += t; }
      for (let i = 0; i < n; i++) { const t = count[(a[i] >>> shift) & (SIDE - 1)]++; b[t] = a[i]; ob[t] = oa[i]; }
      [a, b] = [b, a]; [oa, ob] = [ob, oa];
    }
    key.set(a); order.set(oa); // three passes end in the spare arrays
    for (let i = 0; i < n; i++) { const o = 3 * order[i], k = 3 * i; x[k] = at[o]; x[k + 1] = at[o + 1]; x[k + 2] = at[o + 2]; v[k] = speed[o]; v[k + 1] = speed[o + 1]; v[k + 2] = speed[o + 2]; }
    table.fill(-1); cells = 0;
    for (let i = 0; i < n; ) {
      const k = key[i] >>> CELL, m = cells++, b = 6 * m; first[m] = i; cellKey[m] = k; table[-1 - find(k)] = m;
      for (let d = 0; d < 3; d++) { box[b + d] = Infinity; box[b + 3 + d] = -Infinity; }
      for (; i < n && key[i] >>> CELL === k; i++) for (let d = 0; d < 3; d++) { const p = x[3 * i + d]; if (p < box[b + d]) box[b + d] = p; if (p > box[b + 3 + d]) box[b + 3 + d] = p; }
    }
    first[cells] = n; nodes = groups = 0; grow(0, n, 3 * BITS - 3, false);
  }

  /** Adds the node for particles from..to and everything under it: middle, size in particles, second moments, radius. */
  function grow(from: number, to: number, shift: number, grouped: boolean) {
    while (shift >= 0 && key[from] >>> shift === key[to - 1] >>> shift) shift -= 3;
    const me = nodes++, o = me * NODE, size = to - from; lo[me] = from; hi[me] = to; leaf[me] = size <= LEAF || shift < 0 ? 1 : 0;
    if (!grouped && ((size <= GROUP && shift < CELL) || leaf[me])) { group[groups++] = me; grouped = true; }
    let mx = 0, my = 0, mz = 0, xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0, wide = 0;
    if (leaf[me]) {
      for (let i = from; i < to; i++) { mx += x[3 * i]; my += x[3 * i + 1]; mz += x[3 * i + 2]; }
      mx /= size; my /= size; mz /= size;
      for (let i = from; i < to; i++) { const a = x[3 * i] - mx, b = x[3 * i + 1] - my, c = x[3 * i + 2] - mz, r2 = a * a + b * b + c * c; xx += a * a; yy += b * b; zz += c * c; xy += a * b; xz += a * c; yz += b * c; if (r2 > wide) wide = r2; }
      wide = Math.sqrt(wide);
    } else {
      for (let i = from; i < to; ) { const k = key[i] >>> shift; let a = i, b = to; while (b - a > 1) { const m = (a + b) >> 1; if (key[m] >>> shift === k) a = m; else b = m; } grow(i, b, shift - 3, grouped); i = b; }
      for (let k = me + 1; k < nodes; k = skip[k]) { const q = k * NODE, m = node[q + 3]; mx += m * node[q]; my += m * node[q + 1]; mz += m * node[q + 2]; }
      mx /= size; my /= size; mz /= size;
      for (let k = me + 1; k < nodes; k = skip[k]) {
        const q = k * NODE, m = node[q + 3], a = node[q] - mx, b = node[q + 1] - my, c = node[q + 2] - mz, edge = Math.sqrt(a * a + b * b + c * c) + node[q + 10];
        xx += m * a * a + node[q + 4]; yy += m * b * b + node[q + 5]; zz += m * c * c + node[q + 6]; xy += m * a * b + node[q + 7]; xz += m * a * c + node[q + 8]; yz += m * b * c + node[q + 9]; if (edge > wide) wide = edge;
      }
    }
    skip[me] = nodes;
    node[o] = mx; node[o + 1] = my; node[o + 2] = mz; node[o + 3] = size; node[o + 4] = xx; node[o + 5] = yy; node[o + 6] = zz; node[o + 7] = xy; node[o + 8] = xz; node[o + 9] = yz; node[o + 10] = wide;
  }

  /** Finds the pairs of the grid cells that begin in from..to and adds up how crowded each particle is. */
  function crowd(from: number, to: number) {
    let m = 0; while (first[m] < from) m++;
    rho.fill(0); pairs = 0; some = last = first[m];
    for (; m < cells && first[m] < to; m++) {
      const k = cellKey[m], end = first[m + 1], cx = gather(k), cy = gather(k >>> 1), cz = gather(k >>> 2); let sides = 0;
      for (let s = 14; s < 27; s++) { // half of the 26 cells around it, so each pair comes up once
        const nx = cx + (s % 3) - 1, ny = cy + (Math.floor(s / 3) % 3) - 1, nz = cz + Math.floor(s / 9) - 1; if (nx < 0 || ny < 0 || nx >= WIDE || ny >= WIDE || nz >= WIDE) continue;
        const o = find(spread(nx) | (spread(ny) << 1) | (spread(nz) << 2)); if (o >= 0) around[sides++] = o;
      }
      for (let i = first[m]; i < end; i++) {
        const X = x[3 * i], Y = x[3 * i + 1], Z = x[3 * i + 2]; begin[i] = pairs;
        if (pairs + n > pair.length) { const more = new Uint32Array(2 * pair.length + n); more.set(pair); pair = more; }
        match(X, Y, Z, i + 1, end);
        for (let s = 0; s < sides; s++) {
          const o = around[s], q = 6 * o, dx = Math.max(box[q] - X, X - box[q + 3], 0), dy = Math.max(box[q + 1] - Y, Y - box[q + 4], 0), dz = Math.max(box[q + 2] - Z, Z - box[q + 5], 0);
          if (dx * dx + dy * dy + dz * dz < reach2) match(X, Y, Z, first[o], first[o + 1]);
        }
        let sum = 0;
        for (let k = begin[i]; k < pairs; k++) { const j = pair[k], dx = X - x[3 * j], dy = Y - x[3 * j + 1], dz = Z - x[3 * j + 2], q = Math.sqrt((dx * dx + dy * dy + dz * dz) / reach2), l = (1 - q) * (1 - q), w = l * l * (1 + 4 * q); sum += w; rho[j] += w; }
        rho[i] += sum;
      }
      last = end;
    }
    begin[last] = pairs;
  }
  /** Lists who of from..to is close enough. Writes every one down and counts only the close ones: guessing wrong at a branch costs more than the sum. */
  function match(X: number, Y: number, Z: number, from: number, to: number) {
    const list = pair; let k = pairs;
    for (let j = from; j < to; j++) { const dx = X - x[3 * j], dy = Y - x[3 * j + 1], dz = Z - x[3 * j + 2]; list[k] = j; k += (((dx * dx + dy * dy + dz * dz) / reach2 | 0) - 1) >>> 31; }
    pairs = k;
  }

  const W0 = (21 / (2 * Math.PI)) * (kg / (reach * reach2)), pc = new Float64Array(2);
  /** Pressure and speed of sound, once the crowding of all shares is added up. u, iron and calm in the caller's order. */
  function state(u: Float64Array, iron: Uint8Array, calm: Float64Array) {
    for (let i = 0; i < n; i++) { const o = order[i], r = W0 * (1 + rho[i]); squeeze(iron[o], r, u[o], pc); is[4 * i] = pc[0] / (r * r); is[4 * i + 1] = pc[1]; is[4 * i + 2] = r; is[4 * i + 3] = calm[o]; }
  }

  /** Gravity of points, for the groups that begin in from..to. Far nodes are added up once per group, as a pull that changes across the group (to second order). */
  function pull(from: number, to: number) {
    const g = G * kg;
    for (let m = 0; m < groups; m++) {
      const me = group[m], c = me * NODE; if (lo[me] < from || lo[me] >= to) continue;
      const cx = node[c], cy = node[c + 1], cz = node[c + 2], radius = node[c + 10]; let nears = 0;
      let ax = 0, ay = 0, az = 0, txx = 0, tyy = 0, txy = 0, txz = 0, tyz = 0, uxxx = 0, uxxy = 0, uxxz = 0, uxyy = 0, uxyz = 0, uyyy = 0, uyyz = 0;
      for (let k = 0; k < nodes; ) {
        const o = k * NODE, dx = cx - node[o], dy = cy - node[o + 1], dz = cz - node[o + 2], d2 = dx * dx + dy * dy + dz * dz, both = radius + node[o + 10];
        if (d2 * OPEN * OPEN > both * both) {
          const M = node[o + 3], xx = node[o + 4], yy = node[o + 5], zz = node[o + 6], xy = node[o + 7], xz = node[o + 8], yz = node[o + 9], i2 = 1 / d2, i3 = i2 * Math.sqrt(i2), i5 = 3 * i3 * i2, i7 = 5 * i5 * i2;
          const qx = xx * dx + xy * dy + xz * dz, qy = xy * dx + yy * dy + yz * dz, qz = xz * dx + yz * dy + zz * dz, s = 0.5 * ((xx + yy + zz) * i5 - (qx * dx + qy * dy + qz * dz) * i7) - M * i3;
          ax += dx * s + qx * i5; ay += dy * s + qy * i5; az += dz * s + qz * i5;
          const f3 = M * i3, f5 = M * i5, f7 = M * i7, fx = f5 - f7 * dx * dx, fy = f5 - f7 * dy * dy;
          txx += f5 * dx * dx - f3; tyy += f5 * dy * dy - f3; txy += f5 * dx * dy; txz += f5 * dx * dz; tyz += f5 * dy * dz;
          uxxx += dx * (fx + 2 * f5); uxxy += dy * fx; uxxz += dz * fx; uxyy += dx * fy; uxyz -= f7 * dx * dy * dz; uyyy += dy * (fy + 2 * f5); uyyz += dz * fy;
          k = skip[k];
        } else if (leaf[k]) { for (let j = 3 * lo[k]; j < 3 * hi[k]; j++) near[nears++] = x[j]; k = skip[k]; }
        else k++;
      }
      for (let i = lo[me]; i < hi[me]; i++) {
        const X = x[3 * i], Y = x[3 * i + 1], Z = x[3 * i + 2], a = X - cx, b = Y - cy, d = Z - cz, aa = a * a - d * d, bb = b * b - d * d, ab = 2 * a * b, ad = 2 * a * d, bd = 2 * b * d;
        let gx = ax + txx * a + txy * b + txz * d + 0.5 * (uxxx * aa + uxyy * bb + uxxy * ab + uxxz * ad + uxyz * bd);
        let gy = ay + txy * a + tyy * b + tyz * d + 0.5 * (uxxy * aa + uyyy * bb + uxyy * ab + uxyz * ad + uyyz * bd);
        let gz = az + txz * a + tyz * b - (txx + tyy) * d + 0.5 * (uxxz * aa + uyyz * bb + uxyz * ab - (uxxx + uxyy) * ad - (uxxy + uyyy) * bd);
        for (let j = 0; j < nears; j += 3) { const dx = near[j] - X, dy = near[j + 1] - Y, dz = near[j + 2] - Z, r2 = dx * dx + dy * dy + dz * dz + DOT, s = 1 / (r2 * Math.sqrt(r2)); gx += dx * s; gy += dy * s; gz += dz * s; }
        const o = 8 * i; out[o] += g * gx; out[o + 1] += g * gy; out[o + 2] += g * gz;
      }
    }
  }

  /** Pressure, viscosity, heating and smeared-out gravity, for the pairs crowd found. Returns the fastest signal (m/s). */
  function press() {
    const slope = (20 * W0) / reach2, g = G * kg, reach3 = reach * reach2, list = pair; let fastest = 0;
    for (let i = some; i < last; i++) {
      const X = x[3 * i], Y = x[3 * i + 1], Z = x[3 * i + 2], VX = v[3 * i], VY = v[3 * i + 1], VZ = v[3 * i + 2], P = is[4 * i], C = is[4 * i + 1], R = is[4 * i + 2], calm = is[4 * i + 3], end = begin[i + 1];
      let ax = 0, ay = 0, az = 0, heat = 0, squeezed = 0, tx = 0, ty = 0, tz = 0;
      for (let k = begin[i]; k < end; k++) {
        const j = list[k], j3 = 3 * j, j4 = 4 * j, o = 8 * j, dx = X - x[j3], dy = Y - x[j3 + 1], dz = Z - x[j3 + 2], vx = VX - v[j3], vy = VY - v[j3 + 1], vz = VZ - v[j3 + 2], p = is[j4];
        const r2 = dx * dx + dy * dy + dz * dz, p2 = r2 + DOT, q2 = r2 / reach2, q = Math.sqrt(q2), l = 1 - q, f = slope * l * l * l, rv = dx * vx + dy * vy + dz * vz; let drag = 0, signal = C + is[j4 + 1];
        if (rv < 0) { const w = rv / (q * reach); signal -= 3 * w; drag = (-0.5 * THICK * (calm + is[j4 + 3]) * signal * w) / (R + is[j4 + 2]); }
        if (signal > fastest) fastest = signal;
        const s = f * (P + p + drag) - g * ((14 + q2 * (-84 + q * (140 + q * (-90 + 21 * q)))) / reach3 - 1 / (p2 * Math.sqrt(p2))), fx = dx * s, fy = dy * s, fz = dz * s, d = f * rv, cx = f * (vy * dz - vz * dy), cy = f * (vz * dx - vx * dz), cz = f * (vx * dy - vy * dx);
        ax += fx; ay += fy; az += fz; heat -= d * (P + 0.5 * drag); squeezed += d; tx += cx; ty += cy; tz += cz;
        out[o] -= fx; out[o + 1] -= fy; out[o + 2] -= fz; out[o + 3] -= d * (p + 0.5 * drag); out[o + 4] += d; out[o + 5] += cx; out[o + 6] += cy; out[o + 7] += cz;
      }
      const o = 8 * i; out[o] += ax; out[o + 1] += ay; out[o + 2] += az; out[o + 3] += heat; out[o + 4] += squeezed; out[o + 5] += tx; out[o + 6] += ty; out[o + 7] += tz;
    }
    return fastest;
  }

  return { rho, is, out, order, sort, crowd, state, pull, press, pairs: () => pairs };
}
