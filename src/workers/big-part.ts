import { forces, type Forces } from '../../shared/big/forces.ts';

/** One helper of big.ts. Each step comes as two messages: places (from, to: its share), then the state of all particles. */
export type Ask = { n: number; kg: number; reach: number } | { at: Float64Array; v: Float64Array; from: number; to: number } | { is: Float64Array };
export type Answer = { rho: Float64Array } | { out: Float64Array; fastest: number; /** Time it was busy. */ ms: number };

let f: Forces, ms = 0;
self.onmessage = ({ data }: MessageEvent<Ask>) => {
  const t = performance.now();
  if ('n' in data) { f = forces(data.n, data.kg, data.reach); return; }
  if ('at' in data) { f.sort(data.at, data.v); f.crowd(data.from, data.to); self.postMessage({ rho: f.rho } satisfies Answer); f.out.fill(0); f.pull(data.from, data.to); ms = performance.now() - t; return; }
  f.is.set(data.is); const fastest = f.press(); ms += performance.now() - t; self.postMessage({ out: f.out, fastest, ms } satisfies Answer);
};
