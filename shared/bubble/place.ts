import type { Body, Place, Turn, V3 } from '../sim.ts';

/** How something moves. In the sky: from the star system's zero point, along its axes. In a bubble: from the bubble's middle, along the bubble's axes. */
export type Moving = Pick<Body, 'at' | 'v' | 'facing' | 'spin'>;

export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const size = (a: V3) => Math.sqrt(dot(a, a));
// Read by number: unpacking with [x, y, z] = ... nearly doubled the time of a step with 1,000 things in flight.
/** Turns an arrow. */
export const turn = (q: Turn, a: V3) => spin(q[0], q[1], q[2], q[3], a);
/** Turns an arrow the other way. */
export const back = (q: Turn, a: V3) => spin(-q[0], -q[1], -q[2], q[3], a);
function spin(x: number, y: number, z: number, w: number, r: V3): V3 {
  const a = r[0], b = r[1], c = r[2], tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
  return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx];
}
/** First q, then p. */
export function times(p: Turn, q: Turn): Turn {
  const a = p[0], b = p[1], c = p[2], d = p[3], x = q[0], y = q[1], z = q[2], w = q[3];
  return [d * x + a * w + b * z - c * y, d * y - a * z + b * w + c * x, d * z + a * y - b * x + c * w, d * w - a * x - b * y - c * z];
}
export function unitTurn(q: Turn): Turn { const n = 1 / Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]); return [q[0] * n, q[1] * n, q[2] * n, q[3] * n]; }

/** From the sky into a bubble. Exact, for a bubble that falls freely and for one that turns with a planet. */
export function enter(o: Moving, p: Place): Moving {
  const r = add(o.at, p.at, -1), [x, y, z, w] = p.facing;
  return { at: back(p.facing, r), v: back(p.facing, add(add(o.v, p.v, -1), cross(p.turning, r), -1)), facing: times([-x, -y, -z, w], o.facing), spin: back(p.facing, add(o.spin, p.turning, -1)) };
}
/** From a bubble into the sky. */
export function leave(o: Moving, p: Place): Moving {
  const r = turn(p.facing, o.at);
  return { at: add(p.at, r), v: add(add(p.v, cross(p.turning, r)), turn(p.facing, o.v)), facing: times(p.facing, o.facing), spin: add(p.turning, turn(p.facing, o.spin)) };
}
/** The same bubble with its middle moved on by this place and speed, both along the bubble's axes. */
export function moved(p: Place, at: V3, v: V3): Place { const m = leave({ at, v, facing: [0, 0, 0, 1], spin: [0, 0, 0] }, p); return { ...p, at: m.at, v: m.v }; }
