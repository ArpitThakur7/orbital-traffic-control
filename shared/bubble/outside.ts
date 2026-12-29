import type { Body, Bubble, Laws, Orb, Outside, Patch, Place, V3 } from '../sim.ts';
import { add, back, cross, moved, size, times, turn } from './place.ts';

/** An Outside whose middle can be moved. falls: the bubble falls freely, so nothing in it has weight. */
export interface Around extends Outside { falls: boolean; shift(at: V3, v: V3): void }

/** The pull over the distance: times the way from the planet's centre, it is the pull itself. */
const tug = (orb: Orb, { gravity, fade }: Laws, r: number) => ((gravity * orb.gm) / (r * r * r)) * (fade === 2 ? 1 : (1e7 / r) ** (fade - 2));
/** Moves a list of patches in place, so whoever holds the list sees it too. */
const slide = (list: Patch[], by: V3) => list.forEach((p, i) => (list[i] = { ...p, points: p.points.map((x, k) => x - by[k % 3]) }));
// shortcut: no air anywhere yet, and no wind. shared/forces.ts brings both in M2.
const still = (kelvin: number, gas: number) => ({ kgm3: 0, kelvin, gas, wind: [0, 0, 0] as V3 });
const depth = (orb: Orb, r: number) => orb.sea && { deep: orb.sea.level - r, kgm3: orb.sea.kgm3 };

/** A flat test floor, 512 m wide at height zero, z up. */
export function flat(gravity: number): Around {
  const n = 32, cell = 16, points = new Float32Array((n + 1) ** 2 * 3), index: number[] = [];
  for (let k = 0; k < (n + 1) ** 2; k++) { points[k * 3] = ((k % (n + 1)) - n / 2) * cell; points[k * 3 + 1] = (Math.floor(k / (n + 1)) - n / 2) * cell; }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = y * (n + 1) + x, b = a + n + 1; index.push(a, a + 1, b + 1, a, b + 1, b); }
  const list: Patch[] = [{ id: 'floor', points, index: Uint32Array.from(index) }];
  const o: Around = { falls: false, place: { at: [0, 0, 0], v: [0, 0, 0], facing: [0, 0, 0, 1], turning: [0, 0, 0], near: null }, pull: () => [0, 0, -gravity], patches: () => list, air: () => still(288, 0.029), sea: () => null, shift(at, v) { o.place = moved(o.place, at, v); slide(list, at); } };
  return o;
}

/**
 * A spot on a turning planet, height in metres above orb.radius. At the start x is east, y is north and z is up; moving the middle keeps those axes.
 * It follows the orb you give it, and the list of patches: add and take tiles as they come and go. All the pulls that come from turning are in pull().
 */
export function ground(orb: Orb, lat: number, lon: number, height: number, patches: Patch[], laws: Laws): Around {
  const u = Math.PI / 4 - lat / 2, w = Math.PI / 4 + lon / 2, facing = times([0, 0, Math.sin(w), Math.cos(w)], [Math.sin(u), 0, 0, Math.cos(u)]), [a, b, c] = back(times(orb.facing, facing), orb.spin);
  // From the planet's centre to the bubble's middle, along the bubble's axes.
  let [X, Y, Z]: V3 = [0, 0, orb.radius + height];
  return {
    falls: false,
    get place(): Place { const f = times(orb.facing, facing), r = turn(f, [X, Y, Z]); return { at: add(orb.at, r), v: add(orb.v, cross(orb.spin, r)), facing: f, turning: orb.spin, near: orb.id }; },
    pull([px, py, pz], [vx, vy, vz]) {
      const x = X + px, y = Y + py, z = Z + pz, k = tug(orb, laws, Math.sqrt(x * x + y * y + z * z));
      // Outward push and sideways drift: turning x (what turning does to it + twice its own speed), the other way.
      const ex = b * z - c * y + 2 * vx, ey = c * x - a * z + 2 * vy, ez = a * y - b * x + 2 * vz;
      return [-k * x - b * ez + c * ey, -k * y - c * ex + a * ez, -k * z - a * ey + b * ex];
    },
    patches: () => patches, air: () => still(orb.air?.kelvin ?? 0, orb.air?.gas ?? 0), sea: ([x, y, z]) => depth(orb, size([X + x, Y + y, Z + z])),
    shift(at) { [X, Y, Z] = add([X, Y, Z], at); slide(patches, at); },
  };
}

/** Falling freely near a planet: only the small difference in pull across the bubble is left. The sky moves the middle, so set place before every step. */
export function fall(place: Place, orb: Orb, laws: Laws): Around {
  const o: Around = {
    falls: true, place,
    pull(p) { const { at, facing } = o.place, c = add(at, orb.at, -1), r = add(c, turn(facing, p)), k = tug(orb, laws, size(c)), l = tug(orb, laws, size(r)); return back(facing, [c[0] * k - r[0] * l, c[1] * k - r[1] * l, c[2] * k - r[2] * l]); },
    patches: () => [], air: () => still(orb.air?.kelvin ?? 0, orb.air?.gas ?? 0), sea: (p) => depth(orb, size(add(add(o.place.at, orb.at, -1), turn(o.place.facing, p)))),
    shift(at, v) { o.place = moved(o.place, at, v); },
  };
  return o;
}

/** Puts the middle back on the ship once it is 1 km away: in space in speed too, while over ground the bubble stays still. Says whether it did. */
export function recentre(b: Pick<Bubble, 'move'>, ship: Pick<Body, 'at' | 'v'>, o: Around) {
  if (size(ship.at) < 1000) return false;
  // Whole metres, so 32-bit places near the ship come out exact and nothing at rest is nudged.
  const at = ship.at.map(Math.round) as V3, v: V3 = o.falls ? ship.v : [0, 0, 0]; b.move(at, v); o.shift(at, v); return true;
}

/** Whether the bubble should stand on the ground: from below 2 km and under 100 m/s over it, until above 2.5 km or over 150 m/s, so it never flips back and forth. on: does it now? Ship and orb as in the sky; land: how high the ground is there, above orb.radius. */
export function low(ship: Pick<Body, 'at' | 'v'>, orb: Orb, land: number, on = false) {
  const r = add(ship.at, orb.at, -1); return size(r) - orb.radius - land < (on ? 2500 : 2000) && size(add(add(ship.v, orb.v, -1), cross(orb.spin, r), -1)) < (on ? 150 : 100);
}
