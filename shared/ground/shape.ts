/** The shape of invented ground. The same recipe gives the same ground everywhere, so only whole-number hashing, + - * / and square roots are used here: sin, log and hypot differ in the last digit between browsers. */
export interface Recipe { seed: number; /** metres */ radius: number; /** airless: craters of all sizes. hills: worn hills and valleys */ kind: 'airless' | 'hills' }

// Detail comes in layers, each half the size of the one before. Tile level L uses layers 0 to L + ABOVE, so a finer tile only ever adds to a coarser one.
export const ABOVE = 2;
/** Points along one side of a tile are this far apart, and the smallest craters are three times that. */
export const spacing = (radius: number, level: number) => (radius * 1.5707963267948966) / 64 / 2 ** level;
const WIDEST = 0.075 * 2 ** ABOVE, REACH = 2, STRIDE = 20;

/** The level where points are about 1 m apart (0.7 to 1.4). */
export function finest({ radius }: Recipe) { let level = 0; while (spacing(radius, level) > 1.4142) level++; return level; }

const mix = (h: number) => { h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return h ^ (h >>> 15); };
const hash = (x: number, y: number, z: number, salt: number) => mix(Math.imul(x, 0x8da6b343) + Math.imul(y, 0xd8163841) + Math.imul(z, 0xcb1ab31f) + salt);
const share = (h: number) => (h >>> 0) / 4294967296;
const ramp = (x: number, lo: number, hi: number) => { const t = x <= lo ? 0 : x >= hi ? 1 : (x - lo) / (hi - lo); return t * t * (3 - 2 * t); };

/** Craters wider than D metres on each D x D of old ground. Counts on the Moon give 0.08 to 0.15 (Trask 1966, Gault 1970). */
const CROWD = 0.12;

/** Adds this layer's craters within reach of a place on the ball (metres) to the list. */
function gather(list: number[], { seed, radius: R }: Recipe, layer: number, px: number, py: number, pz: number, reach: number) {
  const least = (WIDEST * R) / 2 ** layer, cell = REACH * least, odds = CROWD * 0.75 * REACH * REACH, salt = mix(seed + Math.imul(layer + 1, 0x9e3779b9)), half = reach + 1.25 * cell;
  const turn = (15e3 * 1737400) / R; // craters wider than this slump into flat floors and central peaks. 15 km on the Moon, less where gravity is stronger
  const x1 = Math.floor((px + half) / cell), y1 = Math.floor((py + half) / cell), z1 = Math.floor((pz + half) / cell), y0 = Math.floor((py - half) / cell), z0 = Math.floor((pz - half) / cell);
  for (let i = Math.floor((px - half) / cell); i <= x1; i++) for (let j = y0; j <= y1; j++) for (let k = z0; k <= z1; k++) {
    const mx = (i + 0.5) * cell, my = (j + 0.5) * cell, mz = (k + 0.5) * cell, off = mx * mx + my * my + mz * mz, lo = R - 1.37 * cell, hi = R + 1.37 * cell;
    if (off > hi * hi || (lo > 0 && off < lo * lo)) continue;
    let h = hash(i, j, k, salt); if (share(h) > odds) continue;
    const next = () => share((h = mix(h + 0x6d2b79f5)));
    // One spot anywhere in the cell. It counts when it lies within half a cell of the surface, which spreads craters evenly over the ball with no seams.
    let x = (i + next()) * cell, y = (j + next()) * cell, z = (k + next()) * cell; const from = Math.sqrt(x * x + y * y + z * z);
    if (from < R - cell / 2 || from >= R + cell / 2 || !from) continue;
    x *= R / from; y *= R / from; z *= R / from;
    const wide = least / Math.sqrt(1 - 0.75 * next()), r = wide / 2, touch = r * REACH, gap = reach + touch, dx = x - px, dy = y - py, dz = z - pz; // twice as wide, a quarter as many
    if (dx * dx + dy * dy + dz * dz > gap * gap) continue;
    const q = wide / turn, q4 = Math.sqrt(Math.sqrt(q)), q8 = Math.sqrt(q4), big = q > 1;
    let deep = big ? 0.2 * turn * q4 * Math.sqrt(q8) : 0.2 * wide, rim = big ? 0.04 * turn * q4 * q8 : 0.04 * wide; // Pike 1977: depth grows as D^0.3 and rims as D^0.4 above that size
    const u = next(), fresh = u * u * u, worn = 0.14 + 0.86 * fresh, flat = Math.max(big ? 0.62 - 0.5 / q : 0.06, 0.3 * (1 - fresh)), soft = (0.03 + 0.5 * (1 - fresh)) * deep * worn;
    deep *= worn; rim *= 0.3 + 0.7 * fresh;
    const peak = big ? deep * 0.45 * ramp(q, 1.1, 3) * (1 - ramp(q, 9, 14)) : 0, at = list.length;
    list.push(x, y, z, touch * touch, 1 / r, rim - deep, deep, rim, soft * soft, flat, 1 / (1 - flat), peak, fresh);
    for (let n = 0; n < 2; n++) { const a = next() - 0.5, b = next() - 0.5, c = next() - 0.5, l = 1 / Math.sqrt(a * a + b * b + c * c + 1e-9); list.push(a * l, b * l, c * l); }
    list.push(big ? 0.06 : 0.03); if (list.length - at !== STRIDE) throw new Error('crater');
  }
}

/** Craters whose middle is within `reach` metres of a direction. */
export function cratersNear(recipe: Recipe, x: number, y: number, z: number, reach: number) {
  const list: number[] = [], k = recipe.radius / Math.sqrt(x * x + y * y + z * z), out: { wide: number; fresh: number }[] = [];
  for (let layer = 0; layer <= ABOVE + 9; layer++) gather(list, recipe, layer, x * k, y * k, z * k, reach);
  for (let n = 0; n < list.length; n += STRIDE) if ((list[n] - x * k) ** 2 + (list[n + 1] - y * k) ** 2 + (list[n + 2] - z * k) ** 2 <= reach * reach) out.push({ wide: 2 / list[n + 4], fresh: list[n + 12] });
  return out;
}

/** Smooth lumps on a grid whose corners each lean a random way. Each layer has its own grid, turned against the others, so no grid shows. */
function lumps(seed: number, layers: number) {
  const seen = new Float64Array(layers * 3).fill(NaN), lean = new Float64Array(layers * 32), g = new Float64Array(4);
  const look = (layer: number, ix: number, iy: number, iz: number) => {
    const s = layer * 3, o = layer * 32; if (seen[s] === ix && seen[s + 1] === iy && seen[s + 2] === iz) return o;
    seen[s] = ix; seen[s + 1] = iy; seen[s + 2] = iz; const salt = seed + Math.imul(layer + 1, 0x5bd1e995);
    for (let c = 0; c < 8; c++) { const h = hash(ix + (c & 1), iy + ((c >> 1) & 1), iz + (c >> 2), salt), a = o + c * 4; lean[a] = (h & 1023) / 511.5 - 1; lean[a + 1] = ((h >>> 10) & 1023) / 511.5 - 1; lean[a + 2] = ((h >>> 20) & 1023) / 511.5 - 1; lean[a + 3] = share(mix(h)); }
    return o;
  };
  return {
    /** Which way the lumps rise, after rise() or rills(). */ g,
    /** Height only, about -0.7 to 0.7. */
    plain(layer: number, x: number, y: number, z: number) {
      const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), o = look(layer, ix, iy, iz), a = x - ix, b = y - iy, c = z - iz, a1 = a - 1, b1 = b - 1, c1 = c - 1;
      const u = a * a * a * (a * (a * 6 - 15) + 10), v = b * b * b * (b * (b * 6 - 15) + 10), w = c * c * c * (c * (c * 6 - 15) + 10);
      const n0 = lean[o] * a + lean[o + 1] * b + lean[o + 2] * c, n1 = lean[o + 4] * a1 + lean[o + 5] * b + lean[o + 6] * c, n2 = lean[o + 8] * a + lean[o + 9] * b1 + lean[o + 10] * c, n3 = lean[o + 12] * a1 + lean[o + 13] * b1 + lean[o + 14] * c;
      const n4 = lean[o + 16] * a + lean[o + 17] * b + lean[o + 18] * c1, n5 = lean[o + 20] * a1 + lean[o + 21] * b + lean[o + 22] * c1, n6 = lean[o + 24] * a + lean[o + 25] * b1 + lean[o + 26] * c1, n7 = lean[o + 28] * a1 + lean[o + 29] * b1 + lean[o + 30] * c1;
      const p = n0 + u * (n1 - n0), q = n2 + u * (n3 - n2), r = n4 + u * (n5 - n4), s = n6 + u * (n7 - n6), t = p + v * (q - p); return t + w * (r + v * (s - r) - t);
    },
    /** The same height, and its slope in g. */
    rise(layer: number, x: number, y: number, z: number) {
      const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), o = look(layer, ix, iy, iz), a = x - ix, b = y - iy, c = z - iz;
      const u = a * a * a * (a * (a * 6 - 15) + 10), v = b * b * b * (b * (b * 6 - 15) + 10), w = c * c * c * (c * (c * 6 - 15) + 10), du = 30 * a * a * (a * (a - 2) + 1), dv = 30 * b * b * (b * (b - 2) + 1), dw = 30 * c * c * (c * (c - 2) + 1);
      let sum = 0, gx = 0, gy = 0, gz = 0;
      for (let k = 0; k < 8; k++) {
        const l = o + k * 4, i = k & 1, j = (k >> 1) & 1, m = k >> 2, wa = i ? u : 1 - u, wb = j ? v : 1 - v, wc = m ? w : 1 - w, n = lean[l] * (a - i) + lean[l + 1] * (b - j) + lean[l + 2] * (c - m), all = wa * wb * wc;
        sum += all * n; gx += all * lean[l] + (i ? du : -du) * wb * wc * n; gy += all * lean[l + 1] + (j ? dv : -dv) * wa * wc * n; gz += all * lean[l + 2] + (m ? dw : -dw) * wa * wb * n;
      }
      g[0] = gx; g[1] = gy; g[2] = gz; return sum;
    },
    /** Stripes that run along a slope, as running water cuts them: -1 in the bed, 1 on the crest. (sx, sy, sz) is the way across them. The slope across is left in g[3], and plain lumps in g[0]. */
    rills(layer: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) {
      const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), o = look(layer, ix, iy, iz), a = x - ix, b = y - iy, c = z - iz;
      const u = a * a * a * (a * (a * 6 - 15) + 10), v = b * b * b * (b * (b * 6 - 15) + 10), w = c * c * c * (c * (c * 6 - 15) + 10);
      let cs = 0, sn = 0, sum = 0;
      for (let k = 0; k < 8; k++) {
        const i = k & 1, j = (k >> 1) & 1, m = k >> 2, all = (i ? u : 1 - u) * (j ? v : 1 - v) * (m ? w : 1 - w), da = a - i, db = b - j, dc = c - m, l = o + k * 4, p = (da * sx + db * sy + dc * sz) * RILLS + lean[l + 3]; sum += all * (lean[l] * da + lean[l + 1] * db + lean[l + 2] * dc);
        const t = p - Math.floor(p + 0.5), t2 = t + 0.25 - Math.floor(t + 0.75); sn += all * 8 * t * (1 - 2 * Math.abs(t)); cs += all * 8 * t2 * (1 - 2 * Math.abs(t2)); // close to sin and cos, from arithmetic alone
      }
      const n = 1 / (Math.sqrt(cs * cs + sn * sn) + 0.15); g[0] = sum; g[3] = -6.2832 * RILLS * sn * n; return cs * n;
    },
  };
}
const RILLS = 1.1;
/** With only the first few sizes of valley there, sand and rock lie in one-size spots. This much of the difference from the average (0.79) is then real. Fitted to what the finest levels show, so a world looks the same from far away and close by. */
const SPOTS = [1, 0.38, 0.44, 0.55, 0.74, 1];

/**
 * Everything that can touch the ground within `reach` metres of a direction, gathered once. at() then gives the height above the planet's radius for any direction in there.
 * A single point and a whole tile come through here, so they agree to the last bit.
 */
export function survey(recipe: Recipe, x: number, y: number, z: number, reach: number, level: number) {
  const { seed, radius: R, kind } = recipe, layers = level + ABOVE + 1, noise = lumps(mix(seed ^ 0x3c6ef372), layers), broadest = lumps(mix(seed ^ 0x1b873593), 2), scale = R / Math.sqrt(x * x + y * y + z * z);
  const list: number[] = [], ends: number[] = [];
  for (let layer = 0; layer < layers; layer++) { if (kind === 'airless') gather(list, recipe, layer, x * scale, y * scale, z * scale, reach); ends.push(list.length); }
  const pits = Float64Array.from(list), near = new Int32Array(list.length / STRIDE), stops = new Int32Array(layers), block = Math.max(1, reach / 6), spot = [NaN, NaN, NaN], size = Float64Array.from({ length: layers }, (_, n) => ((kind === 'hills' ? 1 : 2) * WIDEST * R) / 2 ** n), sea = R > 1e6 ? -0.001 * R : -Infinity, damp = 90, steps = size.findIndex((s) => s < 100), cut = size.map((s) => 0.06 * (s > 3e3 ? Math.sqrt(3e3 / s) : 1));
  const out = { /** height, cover and fresh without the last layer: what a tile one level coarser has here */ old: 0, oldCover: 0, oldFresh: 0, /** dark lava, or sand, 0 to 1 */ cover: 0, /** bright dust thrown out by young craters, or how much a rock layer stands out */ fresh: 0, at: kind === 'airless' ? airless : hills };

  /** The lowest layer: the broad shape of the whole world. shortcut: invented lumps, a NASA height map takes this place in M1. */
  function base(px: number, py: number, pz: number) {
    const k = 1.7 / R; return broadest.plain(0, px * k, py * k, pz * k) + 0.5 * broadest.plain(1, py * k * 2.1, pz * k * 2.1, px * k * 2.1);
  }

  /** Keeps only the craters that touch the small block around this point. The next points are nearly always in the same one. */
  function narrow(ix: number, iy: number, iz: number) {
    spot[0] = ix; spot[1] = iy; spot[2] = iz; let k = 0;
    for (let layer = 0, n = 0; layer < layers; layer++) {
      for (; n < ends[layer]; n += STRIDE) { const x = (ix + 0.5) * block - pits[n], y = (iy + 0.5) * block - pits[n + 1], z = (iz + 0.5) * block - pits[n + 2], far = REACH / pits[n + 4] + 0.867 * block; if (x * x + y * y + z * z < far * far) near[k++] = n; }
      stops[layer] = k;
    }
  }

  function airless(dx: number, dy: number, dz: number) {
    const px = dx * R, py = dy * R, pz = dz * R; const ix = Math.floor(px / block), iy = Math.floor(py / block), iz = Math.floor(pz / block); if (ix !== spot[0] || iy !== spot[1] || iz !== spot[2]) narrow(ix, iy, iz);
    let h = 0.0022 * R * base(px, py, pz), qx = px / size[0], qy = py / size[0], qz = pz / size[0], rough = 0.0048 * size[0], hush = 0, k = 0, dust = 0, dark = 0;
    for (let layer = 0; layer < layers; layer++) {
      if (layer === layers - 1) { out.old = h; out.oldCover = dark; out.oldFresh = dust; } const quiet = 1 - 0.85 * hush; let bump = rough * noise.plain(layer, qx, qy, qz);
      for (; k < stops[layer]; k++) {
        const n = near[k], ax = px - pits[n], ay = py - pits[n + 1], az = pz - pits[n + 2], d2 = ax * ax + ay * ay + az * az; if (d2 >= pits[n + 3]) continue;
        const d = Math.sqrt(d2), e = 1 / (d + 1e-6), c = (ax * pits[n + 13] + ay * pits[n + 14] + az * pits[n + 15]) * e, s = (ax * pits[n + 16] + ay * pits[n + 17] + az * pits[n + 18]) * e, c2 = c * c, s2 = s * s;
        const t = d * pits[n + 4], lobes = 0.5 * (2 * c2 - 1) + 0.5 * s * (4 * s2 - 3) + 0.6 * c * (16 * c2 * c2 - 20 * c2 + 5) + 0.45 * s * (((64 * s2 - 112) * s2 + 56) * s2 - 7), wave = lobes * (t < 0.5 ? 0 : t > 0.9 ? 1 : (t - 0.5) * 2.5), r = t * (1 + pits[n + 19] * wave); // no real crater is a perfect circle
        const w = r > pits[n + 9] ? (r - pits[n + 9]) * pits[n + 10] : 0, inner = pits[n + 5] + pits[n + 6] * w * w, f = r < 0.4 ? 0.4 : r, outer = pits[n + 7] * (1 + 0.35 * wave) * (1 / (f * f * f) - 0.125), gap = inner - outer;
        let own = (inner + outer - Math.sqrt(gap * gap + pits[n + 8])) / 2; const wide = pits[n + 11];
        if (wide && r < 0.3) { const k = 1 - (r / 0.3) * (r / 0.3); own += wide * k * k * k * (1 + 1.4 * r * lobes); }
        else if (pits[n + 19] > 0.05 && w > 0 && w < 1) { const k = w * (2.6 - 0.8 * w) + 0.35 * lobes, u = k - Math.floor(k) - 0.5; own += pits[n + 6] * 1.6 * pits[n + 12] * w * (1 - w) * u * (1 - 4 * u * u); } // young walls slump in steps
        if (t > 1.3) { const k = (REACH - t) / 0.7; own *= k * k * (3 - 2 * k); }
        bump += own; const young = pits[n + 12];
        if (r < 1.1) hush = Math.max(hush, young * (r < 0.9 ? 1 : (1.1 - r) * 5)); // small craters are rare inside a young big one
        if (young > 0.55) { const k = r < 1 ? 1 : (REACH - t); if (k > 0) dust = Math.max(dust, (young - 0.55) * 2.2 * k * (r < 1 ? 0.8 : 0.6 + 0.4 * lobes)); }
      }
      h += bump * quiet;
      if (size[layer] > 8e3 && h < sea + damp) { dark = Math.max(dark, ramp(sea + damp - h, 0, 500)); h = h < sea - damp ? sea : sea + ((h - sea + damp) * (h - sea + damp)) / (4 * damp); } // lava has filled the lowest places flat. Craters under 4 km came later
      const x1 = (2 * qx - qy + 2 * qz) * 0.6666666666666666, y1 = (2 * qx + 2 * qy - qz) * 0.6666666666666666; qz = (-qx + 2 * qy + 2 * qz) * 0.6666666666666666; qx = x1; qy = y1; rough *= 0.54;
    }
    out.cover = dark; out.fresh = dust; return h;
  }

  function hills(dx: number, dy: number, dz: number) {
    const px = dx * R, py = dy * R, pz = dz * R, broad = base(px, py, pz), high = ramp(broad, -0.3, 0.1), g = noise.g, c = 0.6666666666666666, d = c / 2;
    let h = 2600 * broad, qx = px / size[0], qy = py / size[0], qz = pz / size[0], ux = dx, uy = dy, uz = dz, gx = 0, gy = 0, gz = 0, bed = 0, rock = 0, band = 0, steep = 0, firm = -1, sizes = 0; const sand = () => 0.79 + (Math.max(bed, 1 - high * (firm < 0 ? 0.3 : firm)) - 0.79) * SPOTS[Math.min(sizes, 5)]; // 0.3: how steep it is on average
    for (let layer = 0; layer < layers; layer++) {
      const wide = size[layer]; if (layer === layers - 1) { out.old = h; out.oldCover = sand(); out.oldFresh = 0.5 + rock + 0.5 * band; }
      if (wide > 30e3) { if (wide < 9e5) { const v = noise.rise(layer, qx, qy, qz), k = (0.005 + 0.05 * high) * (wide > 1e5 ? 1e5 / wide : 1); h += k * wide * v; gx += k * g[0]; gy += k * g[1]; gz += k * g[2]; } }
      else {
        let v = 0; const long = 2 * wide;
        if (long > 900) { // valleys. They are twice as wide as this layer's other shapes, or their edges would fall between a tile's points
          const up = gx * ux + gy * uy + gz * uz, tx = gx - up * ux, ty = gy - up * uy, tz = gz - up * uz, s2 = tx * tx + ty * ty + tz * tz; steep = (s2 * s2) / (s2 * s2 + 1.5e-6); if (firm < 0) firm = steep; sizes++;
          const force = steep * (0.12 + 0.88 * high) - 0.02, hx = qx / 2, hy = qy / 2, hz = qz / 2, some = ramp(force, 0, 0.2); bed *= 0.85; rock *= 0.6;
          if (force <= 0) v = noise.plain(layer, hx, hy, hz);
          else {
            const n = 1 / Math.sqrt(s2 + 0.0003), sx = (uy * tz - uz * ty) * n, sy = (uz * tx - ux * tz) * n, sz = (ux * ty - uy * tx) * n;
            const w = noise.rills(layer, hx, hy, hz, sx, sy, sz), k = cut[layer] * force * (1 - bed), wet = ramp(-w, -0.1, 0.9), turn = 0.4 * k * g[3] * (1 - wet); // stream beds fill up flat
            gx += turn * sx; gy += turn * sy; gz += turn * sz; h += k * long * (w + 0.5 * wet * wet - 0.3); bed = Math.max(bed, wet * some); rock += 0.3 * w * some; v = g[0];
          }
        } else v = noise.plain(layer, qx, qy, qz);
        if (layer === steps) { const t = h / 110, f = t - Math.floor(t), m = 0.85 * high * steep * (1 - bed); h += 110 * m * (f * f * f * (f * (f * 6 - 15) + 10) - f); band = (share(hash(Math.floor(t), 0, 0, seed)) - 0.5) * 16 * f * f * (1 - f) * (1 - f); } // hard and soft layers of rock wear into steps
        const bare = (1 - 0.9 * bed) * high * (0.25 + 0.75 * steep), crag = 0.3 - Math.abs(v); h += wide * ((0.012 + 0.04 * bare) * v + (long > 900 ? 0.04 : 0.11) * bare * crag); if (long <= 900) rock = rock * 0.8 + 0.5 * crag * bare; // broken rock on the slopes, smooth sand in the beds
      }
      const x1 = (2 * qx - qy + 2 * qz) * c, y1 = (2 * qx + 2 * qy - qz) * c; qz = (-qx + 2 * qy + 2 * qz) * c; qx = x1; qy = y1; if (wide <= 450) continue;
      const x2 = (2 * gx - gy + 2 * gz) * d, y2 = (2 * gx + 2 * gy - gz) * d; gz = (-gx + 2 * gy + 2 * gz) * d; gx = x2; gy = y2;
      const x3 = (2 * ux - uy + 2 * uz) * d, y3 = (2 * ux + 2 * uy - uz) * d; uz = (-ux + 2 * uy + 2 * uz) * d; ux = x3; uy = y3;
    }
    out.cover = sand(); out.fresh = 0.5 + rock + 0.5 * band; return h;
  }
  return out;
}

/** Nothing on this world is lower or higher than this, in metres from its radius. */
export const relief = ({ kind, radius }: Recipe): [number, number] => (kind === 'hills' ? [-9000, 9000] : radius > 1e6 ? [-0.004 * radius, 0.005 * radius] : [-0.16 * radius, 0.05 * radius]);

/** Height in metres above the planet's radius, in this direction from its centre. level: how fine, as in tiles. */
export function heightAt(recipe: Recipe, x: number, y: number, z: number, level = finest(recipe)) {
  const n = Math.sqrt(x * x + y * y + z * z); return survey(recipe, x / n, y / n, z / n, 0, level).at(x / n, y / n, z / n);
}
