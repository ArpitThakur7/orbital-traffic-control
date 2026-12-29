import type { Body, Bubble, Frame } from '../sim.ts';

/** What a worker sends to the screen after a step. Hand its buffers over with it. */
export function frame(b: Pick<Bubble, 'bodies' | 'hits'>, t: number, added: Body[], removed: number[]): Frame {
  const all = b.bodies(), n = all.length, f: Frame = { t, ids: new Int32Array(n), spots: new Float32Array(n * 7), kelvin: new Float32Array(n), added, removed, hits: b.hits(), joints: null };
  all.forEach((x, i) => { f.ids[i] = x.id; f.spots.set(x.at, i * 7); f.spots.set(x.facing, i * 7 + 3); f.kelvin[i] = x.kelvin; });
  return f;
}
export const buffers = (f: Frame) => [f.ids.buffer, f.spots.buffer, f.kelvin.buffer] as ArrayBuffer[];
